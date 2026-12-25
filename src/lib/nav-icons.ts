/**
 * Icon resolution for the navigation registry.
 *
 * `NAV_REGISTRY` stores an icon NAME rather than a component, so
 * `permissions/navigation.ts` stays free of React imports and can be used by
 * the router, tests and the menu alike.
 *
 * This map is explicit, NOT `import * as Icons from "lucide-react"`. A
 * namespace import defeats tree-shaking and pulls the entire icon library —
 * over a thousand components — into the bundle. Phase 09.5 shipped that bug in
 * `BottomNav`; it cost 589 kB before it was found.
 *
 * Adding a registry entry with a new icon means adding it here too. An
 * unmapped name falls back to `Circle` rather than crashing.
 */
import {
  LayoutDashboard, BarChart3, Users, Shield, History, Target, FileText,
  BadgeCheck, Landmark, Banknote, Wallet, Receipt, ArrowLeftRight, BookOpen,
  ClipboardList, Bell, Settings, Handshake, PiggyBank, Layers, PhoneCall,
  Upload, ListChecks, Activity, Workflow, Shuffle, FilePlus, FileClock,
  Calculator, Hourglass, Building2, Briefcase, TrendingUp, UserCircle,
  LifeBuoy, FileCheck, GitMerge, HeartHandshake, ShoppingBag, UserCheck,
  Circle, Crosshair, ClipboardCheck, UserPlus, Network, UserSquare2, UsersRound, Scale, IdCard,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  LayoutDashboard, BarChart3, Users, Shield, History, Target, FileText,
  BadgeCheck, Landmark, Banknote, Wallet, Receipt, ArrowLeftRight, BookOpen,
  ClipboardList, Bell, Settings, Handshake, PiggyBank, Layers, PhoneCall,
  Upload, ListChecks, Activity, Workflow, Shuffle, FilePlus, FileClock,
  Calculator, Hourglass, Building2, Briefcase, TrendingUp, UserCircle,
  LifeBuoy, FileCheck, GitMerge, HeartHandshake, ShoppingBag, UserCheck,
  Circle, Crosshair, ClipboardCheck, UserPlus, Network, UserSquare2, UsersRound, Scale, IdCard,
};

export function navIcon(name: string): LucideIcon {
  return ICONS[name] ?? Circle;
}
