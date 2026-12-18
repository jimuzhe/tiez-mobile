const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const withAndroidTile = (config) => {
  // 1. 修改 AndroidManifest.xml 注册 Service
  config = withAndroidManifest(config, (config) => {
    const mainApplication = config.modResults.manifest.application[0];

    if (!mainApplication.service) {
      mainApplication.service = [];
    }

    mainApplication.service = mainApplication.service.filter(
      (service) => service.$?.['android:name'] !== '.TiezTileService'
    );
    mainApplication.service.push({
      $: {
        'android:name': '.TiezTileService',
        'android:label': '@string/tiez_tile',
        'android:icon': '@mipmap/ic_launcher',
        'android:permission': 'android.permission.BIND_QUICK_SETTINGS_TILE',
        'android:exported': 'true',
      },
      'intent-filter': [
        {
          action: [
            { $: { 'android:name': 'android.service.quicksettings.action.QS_TILE' } },
          ],
        },
      ],
    });

    return config;
  });

  // 2. 注入 Java 类文件（兼容 Android 14+ PendingIntent 要求）
  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const applicationId = config.android?.package || 'com.jimuzhe.tiez';
      const packagePath = applicationId.replace(/\./g, '/');
      const javaFileContent = `package ${applicationId};

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.service.quicksettings.TileService;

public class TiezTileService extends TileService {
    @Override
    public void onClick() {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("tiez://sync-now"));
        intent.setPackage(getPackageName());
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                PendingIntent pendingIntent = PendingIntent.getActivity(
                    this,
                    0,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                startActivityAndCollapse(pendingIntent);
            } else {
                startActivityAndCollapse(intent);
            }
        } catch (Exception e) {
            try {
                startActivity(intent);
            } catch (Exception ignored) {
                // Ignore if background activity launch is restricted by the OS.
            }
        }
    }
}
`;

      const filePath = path.join(
        config.modRequest.platformProjectRoot,
        'app/src/main/java',
        packagePath,
        'TiezTileService.java'
      );

      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, javaFileContent);

      return config;
    },
  ]);

  return config;
};

module.exports = withAndroidTile;
