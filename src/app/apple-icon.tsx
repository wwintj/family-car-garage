import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Apple touch icon (generated). */
export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#1c1c1a",
        color: "#f7f7f5",
        fontSize: 110,
        fontWeight: 700,
        borderRadius: 0,
      }}
    >
      车
    </div>,
    size,
  );
}
