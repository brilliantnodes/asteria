// A link as a code that a phone can scan.
import { useMemo } from "preact/hooks";
import qrcode from "qrcode-generator";

/** While the page runs on somebody's own computer, its links work only there. */
export const isLocal = () => ["localhost", "127.0.0.1"].includes(location.hostname);

export function Code({ text, label = "The link as a code to scan" }) {
  const path = useMemo(() => {
    const code = qrcode(0, "M");
    code.addData(text);
    code.make();
    const size = code.getModuleCount();
    const dots = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.isDark(y, x)) dots.push(`M${x} ${y}h1v1h-1z`);
    return { size, dots: dots.join("") };
  }, [text]);
  return (
    <svg class="code" viewBox={`-3 -3 ${path.size + 6} ${path.size + 6}`} role="img" aria-label={label}>
      <path d={path.dots} />
    </svg>
  );
}
