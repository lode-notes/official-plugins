const maxPluginPackageMiB = 10;
export const maxPluginPackageBytes = maxPluginPackageMiB * 1024 * 1024;

export function checkPluginPackageSize(bundle) {
  const bytes = Buffer.byteLength(bundle);
  if (bytes > maxPluginPackageBytes) {
    throw new Error(`The ${bytes}-byte plugin package exceeds Lode’s ${maxPluginPackageMiB} MiB limit.`);
  }
  return bytes;
}
