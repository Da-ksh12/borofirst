import {
  ThemeProvider as NextThemeProvider,
  type ThemeProviderProps,
} from "next-themes";

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return (
    <NextThemeProvider
      attribute="class"
      // Light by default until every page has been moved onto the theme tokens;
      // dark stays one tap away (top-bar toggle) and a saved choice is kept.
      defaultTheme="light"
      enableSystem
      {...props}
    >
      {children}
    </NextThemeProvider>
  );
}
