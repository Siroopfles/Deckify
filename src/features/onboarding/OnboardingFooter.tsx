import { FC } from "react";
import { Focusable } from "@decky/ui";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";

export const OnboardingFooter: FC<{
  step: number;
  totalSteps: number;
  saving: boolean;
  onSkip: () => void;
  onBack: () => void;
  onNext: () => void;
  onFinish: () => void;
}> = ({ step, totalSteps, saving, onSkip, onBack, onNext, onFinish }) => {
  const { t } = useTranslation();
  return (
    <Focusable
      flow-children="horizontal"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
      }}
    >
      <DeckifyPillButton
        data-testid="onboarding-skip-btn"
        disabled={saving}
        onClick={onSkip}
        style={{ background: "transparent" }}
      >
        {t("onboarding.skipForNow")}
      </DeckifyPillButton>

      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {step > 1 && (
          <DeckifyPillButton
            data-testid="onboarding-back-btn"
            disabled={saving}
            onClick={onBack}
          >
            {t("onboarding.back")}
          </DeckifyPillButton>
        )}
        {step < totalSteps ? (
          <DeckifyPillButton
            data-testid="onboarding-next-btn"
            active
            disabled={saving}
            onClick={onNext}
          >
            {t("onboarding.next")}
          </DeckifyPillButton>
        ) : (
          <DeckifyPillButton
            data-testid="onboarding-finish-btn"
            active
            disabled={saving}
            onClick={onFinish}
          >
            {t("onboarding.finish")}
          </DeckifyPillButton>
        )}
      </div>
    </Focusable>
  );
};
