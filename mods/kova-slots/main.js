// Holds the kova mod's picture files: image() redraws a rewritten file only under mods/,
// and writing inside mods/kova would reload that mod. Draws nothing.
import { View, div } from "gpui-kit";

export default class Slots extends View {
  render() {
    return div();
  }
}
