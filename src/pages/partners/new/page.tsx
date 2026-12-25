/**
 * Create Partner — its own full page (it used to be a pop-up window); see _components/PartnerCreateWizard.tsx.
 */
import { useNavigate } from "react-router-dom";
import PartnerCreateWizard from "../_components/PartnerCreateWizard.tsx";

export default function NewPartnerPage() {
  const navigate = useNavigate();
  return <PartnerCreateWizard onClose={() => navigate("/partners")} />;
}
