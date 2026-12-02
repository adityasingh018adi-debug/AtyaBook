// electron-builder afterPack hook: stamps icon + version info into the Windows exe using
// the pure-JS `resedit` library (works on Windows, macOS and Linux build hosts, no wine).
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const R = ResEdit.default ?? ResEdit;
  const pkg = require('../package.json');
  const exe = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.exe`);
  const data = fs.readFileSync(exe);
  const exeFile = R.NtExecutable.from(data, { ignoreCert: true });
  const res = R.NtExecutableResource.from(exeFile);
  const ico = R.Data.IconFile.from(fs.readFileSync(path.join(__dirname, '../build/icon.ico')));
  const groups = R.Resource.IconGroupEntry.fromEntries(res.entries);
  const iconId = groups.length ? groups[0].id : 1;
  const lang = groups.length ? groups[0].lang : 1033;
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, iconId, lang, ico.icons.map((i) => i.data));
  const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0] ?? R.Resource.VersionInfo.createEmpty();
  const [a, b, c] = pkg.version.split('.').map(Number);
  vi.setFileVersion(a, b, c, 0, 1033);
  vi.setProductVersion(a, b, c, 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    ProductName: 'Dragon PRO', FileDescription: 'Dragon PRO', CompanyName: 'Dragon',
    LegalCopyright: pkg.build.copyright, OriginalFilename: 'Dragon PRO.exe', InternalName: 'Dragon PRO',
    FileVersion: pkg.version, ProductVersion: pkg.version,
  });
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exeFile);
  fs.writeFileSync(exe, Buffer.from(exeFile.generate()));
  console.log('  • afterPack: icon + version info stamped into', path.basename(exe));
};
