import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7CFF] disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-[#8B7CFF] text-[#080B14] hover:bg-[#9D90FF]',
        secondary: 'bg-[#182235] text-[#F5F7FF] border border-white/[0.08] hover:bg-[#1E2A42]',
        outline: 'border border-white/[0.12] bg-transparent text-[#F5F7FF] hover:bg-[#182235]',
        ghost: 'text-[#8993A8] hover:text-[#F5F7FF] hover:bg-white/[0.04]',
        success: 'bg-[#20C997] text-[#080B14] hover:bg-[#2AD8A4]',
        danger: 'bg-[#FF5C70] text-[#080B14] hover:bg-[#FF7082]',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-9 px-3 text-xs',
        lg: 'h-11 px-6 text-sm',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
