import type { IconType } from 'react-icons'
import {
  SiTypescript, SiJavascript, SiHtml5, SiCss, SiSass, SiPython, SiKotlin,
  SiC, SiCplusplus, SiSharp, SiGo, SiRust, SiRuby, SiPhp,
  SiSwift, SiR, SiGit, SiTerraform, SiEslint, SiPrettier, SiNodedotjs,
  SiJson, SiYaml, SiDotenv, SiMarkdown, SiVuedotjs, SiSvelte, SiDart,
  SiScala, SiClojure, SiElixir, SiErlang, SiLua, SiGraphql, SiDocker,
  SiApachegroovy, SiCmake, SiSqlite, SiPerl, SiHaskell, SiFsharp, SiOcaml,
  SiNim, SiZig, SiNginx, SiApache, SiNpm, SiPnpm, SiYarn, SiBun, SiEditorconfig, SiVite, SiVitest, SiJest, SiTailwindcss,
  SiAstro, SiCoffeescript, SiHandlebarsdotjs, SiJulia, SiPug, SiRedis, SiSolidity,
} from 'react-icons/si'
import {
  VscCode, VscTerminal, VscTerminalPowershell, VscJson, VscFile, VscSettings, VscListFlat,
  VscShield, VscMarkdown, VscFileMedia, VscArchive, VscFileZip, VscDatabase, VscFileBinary,
  VscTextSize, VscPackage, VscMap, VscSymbolNamespace,
} from 'react-icons/vsc'
import { BsFiletypeCsv, BsFileText, BsFilePdf, BsFileWord } from 'react-icons/bs'
import { FaDatabase } from 'react-icons/fa6'

// V1 Explorer glyphs: the filename keys here are only presentation hints.
const iconTypes: ReadonlyArray<readonly [keys: string, glyph: IconType, color: string]> = [
  ['ts tsx mts cts', SiTypescript, '#3178c6'],
  ['js mjs cjs es6', SiJavascript, '#f7df1e'],
  ['jsx', SiJavascript, '#61dafb'],
  ['html htm shtml xhtml', SiHtml5, '#e34c26'],
  ['css', SiCss, '#264de4'],
  ['scss sass', SiSass, '#cc6699'],
  ['less', VscCode, '#1d365d'],
  ['py pyw pyi', SiPython, '#3776ab'],
  ['java jav', VscCode, '#007396'],
  ['kt kts', SiKotlin, '#7f52ff'],
  ['c h', SiC, '#555555'],
  ['cpp cc cxx hpp hh hxx', SiCplusplus, '#00599c'],
  ['cs csx', SiSharp, '#239120'],
  ['go gomod gosum gowork', SiGo, '#00add8'],
  ['rs', SiRust, '#dea584'],
  ['rb erb gemspec', SiRuby, '#cc342d'],
  ['php phtml', SiPhp, '#777bb4'],
  ['swift', SiSwift, '#fa7343'],
  ['r rmd rproj rdata rds rhistory rprofile', SiR, '#276dc3'],
  ['sh bash zsh fish', VscCode, '#89e051'],
  ['bat cmd vbs', VscTerminal, '#0078D6'],
  ['gitignore gitattributes gitmodules gitconfig', SiGit, '#F05032'],
  ['tf tfvars hcl', SiTerraform, '#623CE4'],
  ['vscode', VscCode, '#007ACC'],
  ['eslint', SiEslint, '#4B32C3'],
  ['prettier', SiPrettier, '#F7B93E'],
  ['node', SiNodedotjs, '#339933'],
  ['ps1 psm1 psd1', VscTerminalPowershell, '#5391FE'],
  ['json json5 jsonl ndjson', SiJson, '#f7df1e'],
  ['jsonc', VscJson, '#f7df1e'],
  ['csv tsv', BsFiletypeCsv, '#217346'],
  ['yaml yml', SiYaml, '#cb171e'],
  ['toml', VscFile, '#9c4221'],
  ['xml xsd dtd xslt xsl xaml csproj fsproj vbproj props targets', VscCode, '#e34c26'],
  ['ini conf config properties', VscSettings, '#6d6d6d'],
  ['env', SiDotenv, '#ecd53f'],
  ['log', VscListFlat, '#6d6d6d'],
  ['license', VscShield, '#d1d5db'],
  ['md markdown mdown mkdn mkd mdwn mdtxt mdtext', SiMarkdown, '#083fa1'],
  ['mdx', VscMarkdown, '#083fa1'],
  ['txt', BsFileText, '#6d6d6d'],
  ['rst', VscFile, '#6d6d6d'],
  ['apng avif bmp png jpg jpeg jfif gif webp ico tiff tif heic heif', VscFileMedia, '#a074c4'],
  ['svg svgz', VscFileMedia, '#ffb13b'],
  ['vue', SiVuedotjs, '#42b883'],
  ['svelte', SiSvelte, '#ff3e00'],
  ['dart', SiDart, '#0175c2'],
  ['scala sbt', SiScala, '#dc322f'],
  ['clj cljs cljc edn', SiClojure, '#5881d8'],
  ['ex exs', SiElixir, '#4e2a8e'],
  ['erl', SiErlang, '#b83998'],
  ['lua', SiLua, '#000080'],
  ['sql', FaDatabase, '#f55385'],
  ['graphql gql', SiGraphql, '#e10098'],
  ['dockerfile', SiDocker, '#2496ed'],
  ['npm', SiNpm, '#cb3837'],
  ['pnpm', SiPnpm, '#f9ad00'],
  ['yarn', SiYarn, '#2c8ebb'],
  ['bun', SiBun, '#e8ac91'],
  ['editorconfig', SiEditorconfig, '#f0a923'],
  ['vite', SiVite, '#646cff'],
  ['vitest', SiVitest, '#6e9f18'],
  ['jest', SiJest, '#c21325'],
  ['tailwind', SiTailwindcss, '#06b6d4'],
  ['makefile', VscCode, '#6d6d6d'],
  ['gradle', VscCode, '#02303a'],
  ['groovy', SiApachegroovy, '#4298b8'],
  ['cmake', SiCmake, '#064f8c'],
  ['jar war ear', VscArchive, '#e42c2e'],
  ['zip', VscFileZip, '#f1c40f'],
  ['tar gz tgz bz2 xz zst', VscFileZip, '#f39c12'],
  ['rar', VscFileZip, '#8e44ad'],
  ['7z', VscFileZip, '#3498db'],
  ['db', VscDatabase, '#336791'],
  ['sqlite sqlite3 db3', SiSqlite, '#003b57'],
  ['mdb accdb', VscDatabase, '#a4373a'],
  ['exe dll', VscFileBinary, '#3a96dd'],
  ['so', VscFileBinary, '#e95420'],
  ['dylib', VscFileBinary, '#999999'],
  ['bin o a lib', VscFileBinary, '#6d6d6d'],
  ['class', VscFileBinary, '#b07219'],
  ['pyc pyd', VscFileBinary, '#3776ab'],
  ['wasm', VscFileBinary, '#654ff0'],
  ['ttf otf woff woff2 eot', VscTextSize, '#ff69b4'],
  ['deb', VscPackage, '#a80030'],
  ['rpm', VscPackage, '#ee0000'],
  ['pkg dmg ipa', VscPackage, '#999999'],
  ['msi', VscPackage, '#0078d4'],
  ['apk', VscPackage, '#3ddc84'],
  ['pl pm', SiPerl, '#39457e'],
  ['hs lhs', SiHaskell, '#5e5086'],
  ['fs fsx fsi fsscript', SiFsharp, '#378bba'],
  ['ml mli', SiOcaml, '#ec6813'],
  ['nim', SiNim, '#ffe953'],
  ['zig', SiZig, '#f7a41d'],
  ['nginx', SiNginx, '#009639'],
  ['htaccess', SiApache, '#d22128'],
  ['mp3 wav ogg flac m4a aac opus aiff', VscFileMedia, '#ff6b6b'],
  ['mp4 mkv avi mov webm m4v mpeg mpg', VscFileMedia, '#9b59b6'],
  ['pdf', BsFilePdf, '#e74c3c'],
  ['doc docx', BsFileWord, '#2b579a'],
  ['xls xlsx xlsm xlsb', VscFile, '#217346'],
  ['ppt pptx pptm', VscFile, '#d24726'],
  ['odt ods odp', VscFile, '#0066b3'],
  ['map', VscMap, '#6e80a9'],
  ['astro', SiAstro, '#ff5d01'],
  ['coffee', SiCoffeescript, '#6f4e37'],
  ['hbs handlebars', SiHandlebarsdotjs, '#f0772b'],
  ['jade pug', SiPug, '#a86454'],
  ['jl', SiJulia, '#9558b2'],
  ['redis', SiRedis, '#d63e36'],
  ['sol', SiSolidity, '#8189a4'],
  ['proto', VscSymbolNamespace, '#5687c2'],
  ['bicep', VscCode, '#516bb1'],
  ['wgsl glsl vert frag', VscCode, '#9b59b6'],
  ['sv svh', VscCode, '#6e80a9'],
  ['razor cshtml', SiSharp, '#239120'],
]

const icons = new Map<string, { Glyph: IconType; color: string }>()
for (const [keys, Glyph, color] of iconTypes) {
  for (const key of keys.split(' ')) icons.set(key, { Glyph, color })
}

const namedIcons = new Map([
  ['.dockerignore', 'dockerfile'],
  ['package.json', 'node'], ['package-lock.json', 'npm'], ['npm-shrinkwrap.json', 'npm'], ['.npmrc', 'npm'],
  ['pnpm-lock.yaml', 'pnpm'], ['pnpm-workspace.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'], ['.yarnrc', 'yarn'], ['.yarnrc.yml', 'yarn'],
  ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['bunfig.toml', 'bun'],
  ['.editorconfig', 'editorconfig'],
  ['go.mod', 'gomod'], ['go.sum', 'gosum'], ['go.work', 'gowork'], ['go.work.sum', 'gowork'],
  ['cargo.toml', 'rs'], ['cargo.lock', 'rs'], ['rust-toolchain.toml', 'rs'],
  ['requirements.txt', 'py'], ['pyproject.toml', 'py'], ['pipfile', 'py'], ['pipfile.lock', 'py'],
])

const projectConfigIcons = new Map([
  ['eslint', 'eslint'], ['prettier', 'prettier'], ['vite', 'vite'], ['vitest', 'vitest'],
  ['jest', 'jest'], ['tailwind', 'tailwind'],
])

function iconKey(filename: string) {
  // Explorer-style copy suffixes don't change the underlying type hint.
  const name = filename.trim().toLowerCase().replace(/(?:\s+(?:-\s+)?copy(?:\s+\d+)?|\s*\(\d+\))+$/, '')
  // Match the literal .env token, not names such as .envoy or environment.
  if (name === 'env' || /\.env(?=$|[\s._()-])/.test(name)) return 'env'
  const named = namedIcons.get(name)
  if (named) return named
  if (/^(?:dockerfile[.][a-z0-9_-]+|(?:docker-)?compose(?:[.][a-z0-9_-]+)*[.]ya?ml)$/.test(name) ||
      /^(?:.+[.])?dockerignore$/.test(name)) return 'dockerfile'
  if (/^(?:tsconfig(?:[.][a-z0-9_-]+)*[.]jsonc?|.*[.]tsbuildinfo)$/.test(name)) return 'ts'
  const tool = /^(eslint|prettier|vite|vitest|jest|tailwind)[.]config[.](?:[cm]?[jt]s|json|ya?ml)$/.exec(name)?.[1]
  if (tool) return projectConfigIcons.get(tool)
  if (/^[.](?:eslint|prettier)(?:rc(?:[.](?:json|ya?ml|[cm]?js))?|ignore)$/.test(name)) {
    return name.startsWith('.eslint') ? 'eslint' : 'prettier'
  }
  const extension = name.slice(name.lastIndexOf('.') + 1)
  return icons.has(extension) ? extension : undefined
}

export function WorkspaceFileIcon({ filename }: { filename: string }) {
  const key = iconKey(filename)
  const { Glyph, color } = (key && icons.get(key)) || { Glyph: VscFile, color: 'var(--ss-text)' }
  return <Glyph aria-hidden="true" focusable="false" data-file-icon={key ?? 'file'} size={14} color={color} />
}
