// Chainable stand-ins for the element builders: record pictures and text, run .when branches.
export const drawn = { images: [], text: [] };
export class View {}
function el() {
  const p = new Proxy(function () {}, {
    get(_t, k) {
      if (k === "when") return (cond, fn) => { if (cond) fn(p); return p; };
      if (k === "child") return (c) => { if (typeof c === "string") drawn.text.push(c); return p; };
      if (k === "children") return () => p;
      if (k === "frames") return () => { drawn.text.push("<spinner>"); return p; };
      return () => p;
    },
  });
  return p;
}
export const div = el, h_flex = el, v_flex = el;
export const image = (path) => { drawn.images.push(path); return el(); };
