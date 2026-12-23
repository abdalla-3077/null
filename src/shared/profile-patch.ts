import type { ProfilePatch } from './types';

/**
 * Builds a small main-world script that makes the JS-visible browser identity
 * (navigator.userAgent/platform/userAgentData) match the selected device
 * profile. Electron 44 has no UA-metadata override API, so without this the
 * header UA can say Windows Chrome while iframes and navigator.userAgentData
 * still report Linux + Chromium — which bot-verification widgets detect.
 */
export function buildProfilePatchScript(profile: ProfilePatch): string {
  const data = JSON.stringify(profile);
  return `(() => {
  try {
    const profile = ${data};
    const defineGetter = (target, prop, getter) => {
      try {
        Object.defineProperty(target, prop, { configurable: true, enumerable: true, get: getter });
      } catch (e) {}
    };
    const navigatorProto = Object.getPrototypeOf(navigator) || Navigator.prototype;
    defineGetter(navigatorProto, 'platform', () => profile.platform);
    defineGetter(navigatorProto, 'userAgent', () => profile.userAgent);

    if (!profile.userAgentData) {
      defineGetter(navigatorProto, 'userAgentData', () => undefined);
      return;
    }

    const uad = profile.userAgentData;
    const cloneBrands = (items) => items.map((item) => ({ brand: item.brand, version: item.version }));
    const applyMetadata = (target) => {
      if (!target) return target;
      target.brands = cloneBrands(uad.brands);
      target.fullVersionList = cloneBrands(uad.fullVersionList);
      target.mobile = uad.mobile;
      target.platform = uad.platform;
      target.platformVersion = uad.platformVersion;
      target.architecture = uad.architecture;
      target.bitness = uad.bitness;
      target.model = uad.model;
      target.wow64 = uad.wow64;
      target.uaFullVersion = uad.fullVersion;
      return target;
    };

    const current = navigator.userAgentData;
    if (current) {
      const proto = Object.getPrototypeOf(current);
      defineGetter(proto, 'brands', () => cloneBrands(uad.brands));
      defineGetter(proto, 'mobile', () => uad.mobile);
      defineGetter(proto, 'platform', () => uad.platform);
      const originalHighEntropy = proto.getHighEntropyValues;
      if (typeof originalHighEntropy === 'function') {
        try {
          Object.defineProperty(proto, 'getHighEntropyValues', {
            configurable: true,
            writable: true,
            value: function getHighEntropyValues(hints) {
              const requested = Array.isArray(hints) ? hints : [];
              return originalHighEntropy.call(this, requested).then(
                (values) => applyMetadata(Object.assign({}, values)),
                () => applyMetadata({}),
              );
            },
          });
        } catch (e) {}
      }
    } else {
      defineGetter(navigatorProto, 'userAgentData', () => ({
        brands: cloneBrands(uad.brands),
        mobile: uad.mobile,
        platform: uad.platform,
        getHighEntropyValues: (hints) => Promise.resolve(applyMetadata({})),
        toJSON: () => ({ brands: cloneBrands(uad.brands), mobile: uad.mobile, platform: uad.platform }),
      }));
    }
  } catch (e) {}
})();`;
}
