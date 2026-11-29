"use client";

import {
  Blocks, BookOpen, Camera, Car, Coffee, Dumbbell, Gamepad2, Gift, Headphones, HeartPulse, House, LayoutGrid,
  Leaf, Monitor, Paintbrush, PartyPopper, PawPrint, Pill, ShoppingBag, Shirt, Smartphone, Sofa, Sparkles, Tag,
  Tv, Utensils, Wine, Wrench, type LucideIcon,
} from "lucide-react";

import { CATEGORY_ICON_MAP } from "@/lib/blink/types/library";

const ICONS: Record<string, LucideIcon> = {
  Blocks, BookOpen, Camera, Car, Coffee, Dumbbell, Gamepad2, Gift, Headphones, HeartPulse, House, LayoutGrid,
  Leaf, Monitor, Paintbrush, PartyPopper, PawPrint, Pill, ShoppingBag, Shirt, Smartphone, Sofa, Sparkles, Tag,
  Tv, Utensils, Wine, Wrench,
};

/** A library category's icon (stored as an SF-Symbol name) as a lucide icon. */
export function CategoryIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = ICONS[CATEGORY_ICON_MAP[icon] ?? "LayoutGrid"] ?? LayoutGrid;
  return <Icon className={className} aria-hidden />;
}
