/**
 * New Application — the BOROFIRST Loan Application Form as its own full page, every stage named across the top.
 * (It used to open as a pop-up window; see _components/NewApplicationWizard.tsx for what it does.)
 */
import { useNavigate } from "react-router-dom";
import NewApplicationWizard from "../_components/NewApplicationWizard.tsx";

export default function NewApplicationPage() {
  const navigate = useNavigate();
  return <NewApplicationWizard onClose={() => navigate("/applications")} />;
}
