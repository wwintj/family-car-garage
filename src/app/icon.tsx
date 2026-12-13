import { ImageResponse } from "next/og";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

/** App icon (generated, no image files in the repository). */
export default function Icon() {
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
        fontSize: 300,
        fontWeight: 700,
        borderRadius: 96,
      }}
    >
      车
    </div>,
    size,
  );
}
