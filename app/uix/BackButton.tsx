import { useRouter } from "next/navigation";
import { FC } from "react";
import { adminButtons } from "@/lib/ui/admin-buttons";
//import { Button } from '../ui/button';

interface BackButtonProps {
  className?: string;
}

const BackButton: FC<BackButtonProps> = ({ className = "" }) => {
  const router = useRouter();

  const handleBack = () => {
    router.back();
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      className={`${adminButtons.outline} mt-6 ${className}`}
    >
      Back
    </button>
  );
};

export default BackButton;
