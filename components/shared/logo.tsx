import Image from "next/image";
import { cn } from "@/lib/utils";

interface LogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
}

const sizeMap = {
  sm: 40,
  md: 64,
  lg: 88,
};

export function Logo({ className, size = "md" }: LogoProps) {
  const px = sizeMap[size];
  return (
    <Image
      src="/login-brand-logo.png"
      alt="恩久智脑 Logo"
      width={px}
      height={px}
      className={cn("object-contain [mix-blend-mode:multiply] dark:[mix-blend-mode:normal]", className)}
      priority
    />
  );
}
