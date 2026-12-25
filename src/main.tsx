import { createRoot } from "react-dom/client";
import App from "./App.tsx";

import { installPhoneGuard } from "./lib/phone-guard.ts";

installPhoneGuard();
createRoot(document.getElementById("root")!).render(<App />);
