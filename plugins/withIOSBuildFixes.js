const { withPodfile } = require('expo/config-plugins');

const MARKER = '# TieZ Xcode compatibility fixes';

const POST_INSTALL_SNIPPET = `
    ${MARKER}
    min_ios_target = (podfile_properties['ios.deploymentTarget'] || '15.1').to_s
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |build_config|
        current = build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'].to_s
        if current.empty? || Gem::Version.new(current) < Gem::Version.new(min_ios_target)
          build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = min_ios_target
        end
      end
    end

    # fmt 11.0.2 triggers consteval errors under newer Apple Clang (Xcode 26.4+/27+).
    fmt_base_h = File.join(installer.sandbox.root.to_s, 'fmt', 'include', 'fmt', 'base.h')
    if File.exist?(fmt_base_h)
      original = File.read(fmt_base_h)
      patched = original.gsub(
        /(#elif defined\\(__cpp_consteval\\)\\n#\\s*define FMT_USE_CONSTEVAL )1/,
        '\\10'
      )
      if patched != original
        File.chmod(0o644, fmt_base_h)
        File.write(fmt_base_h, patched)
      end
    end
`;

module.exports = function withIOSBuildFixes(config) {
  return withPodfile(config, mod => {
    const contents = mod.modResults.contents;
    if (contents.includes(MARKER)) return mod;

    const anchor = /react_native_post_install\([\s\S]*?\n\s*\)/;
    if (!anchor.test(contents)) {
      throw new Error('Could not locate react_native_post_install block in generated Podfile.');
    }

    mod.modResults.contents = contents.replace(anchor, match => `${match}\n${POST_INSTALL_SNIPPET}`);
    return mod;
  });
};
