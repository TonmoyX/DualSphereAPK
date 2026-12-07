// Config plugin: declares the background "ready for calls" service (react-native-background-actions) as a
// specialUse foreground service, required on Android 14+, and adds the permissions it needs. Keeps the socket
// connected while the app is in the background or swiped away, so incoming calls ring without Firebase.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const SERVICE = 'com.asterinet.react.bgactions.RNBackgroundActionsTask';
const PERMISSIONS = [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'android.permission.POST_NOTIFICATIONS',
];

module.exports = function withCallService(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    AndroidConfig.Permissions.ensurePermissions(manifest, PERMISSIONS);
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    app.service = app.service ?? [];
    let svc = app.service.find((s) => s.$['android:name'] === SERVICE);
    if (!svc) {
      svc = { $: { 'android:name': SERVICE } };
      app.service.push(svc);
    }
    svc.$['android:foregroundServiceType'] = 'specialUse';
    svc.$['android:exported'] = 'false';
    svc.property = [
      { $: { 'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE', 'android:value': 'Keeps a live connection so incoming voice/video calls can ring' } },
    ];
    return cfg;
  });
};
