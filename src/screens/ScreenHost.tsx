import ScreenView from "./engine.tsx";
import { screenById } from "./index.ts";

export default function ScreenHost({ id }: { id: string }) {
  const screen = screenById(id);
  return screen ? <ScreenView key={screen.id} screen={screen} /> : null;
}
