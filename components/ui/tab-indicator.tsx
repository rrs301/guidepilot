"use client";

import { motion } from "framer-motion";

/**
 * The blue line under the selected tab. Render it inside the selected tab only (which needs
 * `relative`); Framer Motion slides it from the old tab to the new one because the
 * `layoutId` stays the same. Give each tab bar its own `layoutId`.
 */
export function TabIndicator({ layoutId }: { layoutId: string }) {
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden
      className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-blue"
      transition={{ type: "spring", stiffness: 500, damping: 40 }}
    />
  );
}
