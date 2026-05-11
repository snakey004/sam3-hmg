import "./globals.css";

export const metadata = {
  title: "HMG Editor",
  description: "Promptable concept segmentation — text, exemplars, and clicks.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
