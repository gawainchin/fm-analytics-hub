export function SkinPicker(){
  return <label className="skin-picker">Skin
    <select data-skin-picker="" defaultValue={document.documentElement.dataset.skin}>
      <option value="fm">FM Classic</option>
      <option value="cm">Classic CM</option>
      <option value="pixel">Pixel</option>
      <option value="floodlights">Floodlights</option>
    </select>
  </label>
}
export function HubMark(){
  return <span className="hub-mark" aria-hidden="true"/>
}
