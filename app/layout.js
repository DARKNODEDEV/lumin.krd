import "./globals.css";

export const metadata = {
  title: "VX Studio",
  description: "A private AI workspace.",
  icons: {
    icon: "/vx-logo.png",
    apple: "/vx-logo.png",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}