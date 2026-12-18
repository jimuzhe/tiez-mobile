// Builds the "上传到电脑" App Intent into the app target. App Intents must live in the target
// Xcode extracts their metadata from, so the sources are copied there rather than left in the
// TieZShortcuts pod (which shares the MQTT code with the app's own uploads). The intent's
// strings go in as <lang>.lproj resources of the app.
const fs = require('node:fs');
const path = require('node:path');
const { IOSConfig, withXcodeProject } = require('expo/config-plugins');

const sources = [
  ['shortcut-intent', 'UploadToComputerIntent.swift'],
  ['../modules/tiez-shortcuts/ios', 'MqttRelayConfig.swift'],
  ['../modules/tiez-shortcuts/ios', 'MqttSeal.swift'],
  ['../modules/tiez-shortcuts/ios', 'MiniMQTT.swift'],
  ['../modules/tiez-shortcuts/ios', 'ShortcutStrings.swift'],
  ['../modules/tiez-shortcuts/ios', 'ShortcutUploadLog.swift'],
];
const resources = ['Localizable.strings', 'AppShortcuts.strings'];

module.exports = function withShortcutIntent(config) {
  return withXcodeProject(config, mod => {
    const project = mod.modResults;
    const { XcodeUtils } = IOSConfig;
    const projectName = XcodeUtils.getProjectName(mod.modRequest.projectRoot);
    const appDirectory = path.join(mod.modRequest.platformProjectRoot, projectName);
    for (const [folder, file] of sources) {
      fs.copyFileSync(path.join(__dirname, folder, file), path.join(appDirectory, file));
      const filepath = `${projectName}/${file}`;
      if (!project.hasFile(filepath)) {
        XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName: projectName, project });
      }
    }
    const appTarget = XcodeUtils.getApplicationNativeTarget({ project, projectName });
    for (const lang of Object.keys(mod.locales ?? {})) {
      const folder = `${lang}.lproj`;
      fs.mkdirSync(path.join(appDirectory, folder), { recursive: true });
      const groupName = `${projectName}/${folder}`;
      XcodeUtils.ensureGroupRecursively(project, groupName);
      for (const resource of resources) {
        fs.copyFileSync(path.join(__dirname, 'shortcut-intent', folder, resource), path.join(appDirectory, folder, resource));
        const filepath = `${projectName}/${folder}/${resource}`;
        if (!project.hasFile(filepath)) {
          XcodeUtils.addResourceFileToGroup({ filepath, groupName, project, targetUuid: appTarget.uuid, isBuildFile: true });
        }
      }
    }
    return mod;
  });
};
