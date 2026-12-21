// Adapted from Marmo UI Radio Card at 300fd8b0b2162a93af8d8e22000a8fd11201289b.
// Copyright (c) 2026 Marmo UI. See marmo-radio-card.LICENSE.
import * as React from "react";
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import styles from "./onboarding.module.css";

export const RadioCard = React.forwardRef<
  React.ElementRef<typeof RadioGroupPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Root>
>((props, ref) => <RadioGroupPrimitive.Root {...props} ref={ref} />);
RadioCard.displayName = RadioGroupPrimitive.Root.displayName;

export const RadioCardItem = React.forwardRef<
  React.ElementRef<typeof RadioGroupPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <div className={className}>
    <RadioGroupPrimitive.Item {...props} ref={ref} className={styles.radioHit}>
      <RadioGroupPrimitive.Indicator />
    </RadioGroupPrimitive.Item>
    <div className={styles.radioPaint} aria-hidden="true">
      {children}
    </div>
  </div>
));
RadioCardItem.displayName = RadioGroupPrimitive.Item.displayName;
