// The runtime version is the native fingerprint. Version numbers alone do not change native code,
// and EAS bumps versionCode during a build, which would otherwise break the match with OTA updates.
/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  sourceSkips: ['ExpoConfigVersions', 'ExpoConfigRuntimeVersionIfString', 'PackageJsonAndroidAndIosScriptsIfNotContainRun'],
};
