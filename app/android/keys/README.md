# The test signing key

Android only installs an app that is **signed**, and it only lets a new version replace an old one when both were signed with the same key. That is how a phone knows an update really comes from the people who made the app.

`test-signing.jks` is a signing key for **test builds only**. It is in this public repository on purpose, with its password (`pcbb-test`) written in `app/build.gradle.kts`. Because of that:

- every test build, whether made on GitHub or on your own computer, can be installed over the one before it;
- **anyone** could sign their own app with this key. So a test build proves nothing about who made it, and it must never be handed out as the real app.

To keep the two apart, a build signed with this key gets its own app id (`io.github.alijatt1149097.pcbb.test`). A properly signed app can later be installed next to it.

| | |
| --- | --- |
| App id of a test build | `io.github.alijatt1149097.pcbb.test` |
| SHA-1 of the test key | `6F:37:74:F0:77:EE:42:BA:04:33:90:99:32:65:E8:86:9B:2F:98:EE` |
| SHA-256 of the test key | `DA:7D:31:7B:19:15:F8:3D:9C:0B:DC:62:71:A3:6F:17:4D:B7:CB:00:AE:58:8B:58:30:3D:7E:27:91:FA:26:F5` |

(The app id and SHA-1 are what Google asks for when you register the app for "Sign in with Google".)

## Signing a real release

Before the app goes to the Play Store, or to people outside the project, make a private key and keep it out of the repository:

```
keytool -genkeypair -keystore pcbb-release.jks -alias pcbb -keyalg RSA -keysize 2048 -validity 10000
```

Then tell the build where it is with four environment variables. On GitHub they would be repository **secrets**:

```
PCBB_KEYSTORE_FILE=/full/path/to/pcbb-release.jks
PCBB_KEYSTORE_PASSWORD=...
PCBB_KEY_ALIAS=pcbb
PCBB_KEY_PASSWORD=...
```

With those set, `./gradlew assembleRelease` signs with the private key and uses the real app id `io.github.alijatt1149097.pcbb`. Keep a safe copy of that key: if it is lost, the app can never be updated again.
