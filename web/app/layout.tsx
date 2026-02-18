import "./globals.css";

export const metadata = {
  title: "CPG IDE",
  description: "Explore a codebase through its Code Property Graph",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

