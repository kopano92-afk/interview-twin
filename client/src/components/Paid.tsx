import type { ReactNode } from "react";
import { usePaymentsOn } from "../lib/plan";

/** Shows its children only while payments are switched on. */
export function PaidOnly({ children }: { children: ReactNode }) {
  return usePaymentsOn() ? <>{children}</> : null;
}

/** A "See plans" link that is left out while payments are switched off. */
export function PlansLink({ className, children = "See plans" }: { className?: string; children?: ReactNode }) {
  if (!usePaymentsOn()) return null;
  return (
    <>
      {" "}
      <a href="#/pricing" className={className}>
        {children}
      </a>
    </>
  );
}
