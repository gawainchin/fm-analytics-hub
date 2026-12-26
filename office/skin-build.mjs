import {copyFile, mkdir, readFile} from 'node:fs/promises'

// Keep the original Office palette as each token's fallback. This also covers
// the report stylesheets imported by individual components. Pitch art, result
// colours, alpha overlays and team badges keep their independent meanings.
const groups = {
  canvas: '0b1121 0d182c 0e192e 101729 101b30 111a2e 111a30 111b2f 111d32 111d33 11203b 121d34 131d31 131e34 131f36 142038',
  surface: '152447 172239 172748 182339 18253d 19263f',
  raised: '182d50 192944 192d51 192f5e 1b3255 1d2b48 1d2d4d 1e304e 1e3050 1e3055 202c47 203761 213556 213862 223455 223658 23344f 233553 23365b 233759 243455 243656 243756 263959 283e63 293854 293b60 2a3954',
  selected: '102d76 123b9c 123f9e 173989 205ed7 223d71 233c70 234073 234378 254272 27416b 2757c4 2a4b84 2c3d5f 304e81 31476b 315592 3166da 364e79 374a69 394762 425c87 4279ee',
  rule: '273452 2a3650 2a3651 2d3b57 32405b 324567 344761 35486b 364969 37496b 37537c 395480 395984 3a4d6c 3b5178 3b5277 3c546b 3d5b86 415374 415375 415476 425878 435571 445b80 4773cc',
  muted: '91a8c9 93aac9 95a8c6 96a8c6 98a9ca 98abc9 99aac6 a7b7d1 a8bbdd a9bbd8 aab9d3 acbed8 adbedc aebed8 aec0dc b1c1dc b2c3de b5c8e6 b8c9e5 b9c8e1 bbc9df bcd0f1 bcd1f1 bdcde7 becfe8 bfd0ea bfd1eb c0cde4 c0d0e8 c1cde2 c1cee4 c2cee3 c2d0ea c2d4ed c4d1ea c4d2e9 c4d3ec c4d3ef c5d5ee c6d6ee c7d1e6 c7d7ee c8d6ef cad8ed cad9f2 caddf9 ccdaef cedcf4 cfdbef d2dff5 d3e3ff d4dff2 d4dff3 d4e3fa d4e4fd d6e3fa',
  link: '9ac6ff 9ec5ff 9fc9ff 9fceff a3d3ff a4c6f7 a5caff a6ceff a8caff a9caff a9ceff abd1ff afcdff afcfff b5d5ff b7dcff bdd6fc bfd9ff cce2ff cedfff d5e1f5 d5e6ff d8e6ff d9e8ff daedff ddf2ff dfebff e0edff e2edff',
  text: 'ebf0fc ebf3ff eff4ff f5f8ff f6f9ff'
}
const tokens = new Map()
for (const [name, list] of Object.entries(groups)) {
  for (const hex of list.split(' ')) tokens.set('#'+hex, name)
}
export const skinStyles = {
  name:'office-skins',
  setup(build) {
    build.onLoad({filter:/\.css$/}, async ({path}) => {
      if (path.endsWith('skins.css')) return
      const css = await readFile(path,'utf8')
      const contents = css.replace(/#[a-f0-9]{6}\b|\bwhite\b(?=\s*[;}])/gi, value => {
        const token = value === 'white' ? 'text' : tokens.get(value.toLowerCase())
        return token ? 'var(--skin-'+token+', '+value+')' : value
      })
      return {contents,loader:'css'}
    })
  }
}
export async function skinAssets(source) {
  await mkdir('dist/assets',{recursive:true})
  for (const name of ['skin.js','mark.svg','favicon.svg','terrace.webp','red.svg','blue.svg','vale.webp','annual.woff2','pixel.woff2']) {
    await copyFile((name==='mark.svg'?source+'/..':source)+'/'+name,'dist/assets/'+name)
  }
}
