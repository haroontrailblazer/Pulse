import {
  existsSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";

const root = resolve(import.meta.dirname, "..");
const toolchain = join(root, ".cache", "android-toolchain");
const executable = process.platform === "win32" ? "java.exe" : "java";
const localJdk = join(toolchain, "jdk");
const candidates = existsSync(localJdk)
  ? [
      localJdk,
      ...readdirSync(localJdk, { withFileTypes: true })
        .filter((p) => p.isDirectory())
        .map((p) => join(localJdk, p.name)),
    ]
  : [];
const javaHome =
  candidates.find((p) => existsSync(join(p, "bin", executable))) ||
  process.env.JAVA_HOME;
const localSdk = join(toolchain, "sdk");
const sdk = existsSync(join(localSdk, "platforms", "android-36", "android.jar"))
  ? localSdk
  : process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!javaHome || !sdk) {
  console.error(
    "Java 21 and Android SDK 36 are required. See the Android setup section in README.md.",
  );
  process.exit(1);
}
const javaCheck = spawnSync(join(javaHome, "bin", executable), ["-version"], {
  encoding: "utf8",
});
const version = `${javaCheck.stdout || ""}${javaCheck.stderr || ""}`.match(
  /version "(\d+)/,
)?.[1];
if (Number(version) < 21 || !version) {
  console.error(
    "The Android build requires Java 21 or newer. Select a compatible JAVA_HOME.",
  );
  process.exit(1);
}
// The release key lives outside the repo; android/app/build.gradle reads the
// same file. A missing key is a stop, never a silent fall back to a debug build.
const signing =
  process.env.PULSE_SIGNING ||
  join(homedir(), ".pulse-signing", "pulse-release.properties");
if (!existsSync(signing)) {
  console.error(
    `Release signing file not found: ${signing}. Set PULSE_SIGNING to a properties file with storeFile, storePassword, keyAlias and keyPassword.`,
  );
  process.exit(1);
}
const androidUser = join(toolchain, "user");
mkdirSync(androidUser, { recursive: true });
writeFileSync(
  join(root, "android", "local.properties"),
  `sdk.dir=${sdk.replaceAll("\\", "/")}\n`,
);
const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: sdk,
  ANDROID_USER_HOME: androidUser,
  PULSE_SIGNING: signing,
  GRADLE_USER_HOME:
    process.env.GRADLE_USER_HOME ||
    (process.platform === "win32"
      ? join(tmpdir(), "pulse-gradle")
      : join(root, ".cache", "gradle")),
};
const args = [
  "-p",
  "android",
  "assembleRelease",
  "testReleaseUnitTest",
  "--no-daemon",
  "--max-workers=2",
  "--console=plain",
  "--no-watch-fs",
];
const result =
  process.platform === "win32"
    ? spawnSync("cmd.exe", ["/d", "/c", "android\\gradlew.bat", ...args], {
        cwd: root,
        env,
        stdio: "inherit",
      })
    : spawnSync("./android/gradlew", args, {
        cwd: root,
        env,
        stdio: "inherit",
      });
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status || 1);
const versionName = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
).version;
const output = join(root, "releases", `Pulse-${versionName}-Android.apk`);
mkdirSync(join(root, "releases"), { recursive: true });
copyFileSync(
  join(
    root,
    "android",
    "app",
    "build",
    "outputs",
    "apk",
    "release",
    "app-release.apk",
  ),
  output,
);
console.log(`\nSigned release APK: ${output}`);
