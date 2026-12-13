import { Component, ErrorInfo, ReactNode } from "react";
import { DialogButton, Focusable } from "@decky/ui";

export interface DeckifyErrorBoundaryProps {
  mode: "silent" | "card";
  label?: string;
  resetKey?: string | number;
  tryAgainLabel?: string;
  errorMessage?: string;
  onReset?: () => void;
  onError?: (error: Error, info: ErrorInfo) => void;
  children: ReactNode;
}

export interface DeckifyErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  retryFocused?: boolean;
}

const DEFAULT_ERROR_MESSAGE =
  "Couldn't load this section — Spotify or the local engine did not respond. Select Try again to reload.";

export class DeckifyErrorBoundary extends Component<
  DeckifyErrorBoundaryProps,
  DeckifyErrorBoundaryState
> {
  constructor(props: DeckifyErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): DeckifyErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps: DeckifyErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[DeckifyErrorBoundary]", this.props.label ?? "section", error);
    this.props.onError?.(error, info);
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.mode === "silent") {
      return null;
    }

    const message = this.props.errorMessage ?? DEFAULT_ERROR_MESSAGE;
    const buttonLabel = this.props.tryAgainLabel ?? "Try again";

    return (
      <Focusable
        data-testid="deckify-error-card"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: 16,
          borderRadius: 8,
          background: "var(--deckify-surface, #1A222C)",
          color: "var(--deckify-text, #FFFFFF)",
          border: "1px solid var(--deckify-danger, #E5484D)",
          boxSizing: "border-box",
        }}
      >
        {this.props.label && (
          <div
            data-testid="deckify-error-label"
            style={{
              fontSize: "calc(14px * var(--deckify-scale, 1))",
              fontWeight: 700,
              color: "var(--deckify-danger, #E5484D)",
            }}
          >
            {this.props.label}
          </div>
        )}
        <div
          data-testid="deckify-error-message"
          style={{
            fontSize: "calc(13px * var(--deckify-scale, 1))",
            color: "var(--deckify-text-muted, #B8BCBF)",
            lineHeight: 1.4,
          }}
        >
          {message}
        </div>
        <div>
          <DialogButton
            onClick={this.handleReset}
            onGamepadFocus={() => this.setState({ retryFocused: true })}
            onGamepadBlur={() => this.setState({ retryFocused: false })}
            style={{
              width: "auto",
              minWidth: "auto",
              minHeight: 44,
              padding: "8px 16px",
              fontSize: "calc(13px * var(--deckify-scale, 1))",
              fontWeight: 700,
              outline: this.state.retryFocused ? "var(--deckify-focus-ring, 2px solid #1DB954)" : undefined,
              outlineOffset: this.state.retryFocused ? "1px" : undefined,
            }}
          >
            {buttonLabel}
          </DialogButton>
        </div>
      </Focusable>
    );
  }
}
