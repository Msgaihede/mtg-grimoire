import { useEffect, useRef } from "react";
import { animate, useMotionValue, type MotionValue } from "motion/react";
import { NUMBER_POP, SPRING } from "@/lib/motion";

/**
 * The number's pop: it grows to `NUMBER_POP` the moment `value` changes and springs back — a tap
 * counted where it was made. Not on the first draw, and not under reduced motion.
 */
export function usePop(value: bigint | number, reduced: boolean): MotionValue<number> {
  const scale = useMotionValue(1);
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    if (reduced) return;
    scale.set(NUMBER_POP);
    void animate(scale, 1, SPRING.press);
  }, [value, reduced, scale]);
  return scale;
}
