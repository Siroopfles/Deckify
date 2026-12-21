import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    exportDiagnosticsZip: vi.fn(),
    factoryReset: vi.fn(),
  },
}));

import { rpcClient } from "../../core/rpcClient";
import { FactoryResetConfirmModal, PrivacyDiagnosticsCard } from "./PrivacyDiagnosticsCard";

describe("PrivacyDiagnosticsCard", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exports diagnostics zip and displays path, size, and manifest", async () => {
    vi.mocked(rpcClient.exportDiagnosticsZip).mockResolvedValueOnce({
      ok: true,
      path: "/home/deck/diagnostics.zip",
      size_bytes: 1234,
      manifest: ["settings.json", "logs.txt"],
    } as any);

    render(<PrivacyDiagnosticsCard refreshStatus={refreshStatus} showToast={showToast} />);
    fireEvent.click(screen.getByTestId("export-diagnostics-zip-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("diagnostics-zip-result")).toBeTruthy();
    });
    expect(screen.getByTestId("diagnostics-zip-path").textContent).toBe("/home/deck/diagnostics.zip");
    expect(screen.getByTestId("diagnostics-zip-manifest").textContent).toContain("settings.json");
    expect(screen.getByTestId("diagnostics-zip-manifest").textContent).toContain("logs.txt");
    expect(showToast).toHaveBeenCalledWith("Diagnostics saved: /home/deck/diagnostics.zip");
  });

  it("handles export diagnostics error response and missing optional fields", async () => {
    vi.mocked(rpcClient.exportDiagnosticsZip).mockResolvedValueOnce({
      ok: false,
      error: "Disk full",
    } as any);

    render(<PrivacyDiagnosticsCard refreshStatus={refreshStatus} showToast={showToast} />);
    fireEvent.click(screen.getByTestId("export-diagnostics-zip-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("privacy-diagnostics-error").textContent).toBe("Disk full");
    });
    expect(showToast).toHaveBeenCalledWith("Disk full");

    vi.mocked(rpcClient.exportDiagnosticsZip).mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getByTestId("export-diagnostics-zip-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("privacy-diagnostics-error").textContent).toBe(
        "Failed to export diagnostics zip",
      );
    });
  });

  it("handles export fallback when response lacks error message or manifest/size", async () => {
    vi.mocked(rpcClient.exportDiagnosticsZip).mockResolvedValueOnce({
      ok: false,
    } as any);

    render(<PrivacyDiagnosticsCard refreshStatus={refreshStatus} showToast={showToast} />);
    fireEvent.click(screen.getByTestId("export-diagnostics-zip-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("privacy-diagnostics-error").textContent).toBe(
        "Failed to export diagnostics zip",
      );
    });

    vi.mocked(rpcClient.exportDiagnosticsZip).mockResolvedValueOnce({
      ok: true,
      path: "/tmp/d.zip",
    } as any);
    fireEvent.click(screen.getByTestId("export-diagnostics-zip-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("diagnostics-zip-path").textContent).toBe("/tmp/d.zip");
    });
  });

  it("opens factory reset modal, cancels via Escape and button, and confirms preserving backups", async () => {
    vi.mocked(rpcClient.factoryReset).mockResolvedValueOnce({ ok: true } as any);

    render(<PrivacyDiagnosticsCard refreshStatus={refreshStatus} showToast={showToast} />);
    fireEvent.click(screen.getByTestId("open-factory-reset-btn"));
    expect(screen.getByTestId("factory-reset-confirm-modal")).toBeTruthy();

    // Cancel via button
    fireEvent.click(screen.getByTestId("cancel-factory-reset-btn"));
    expect(screen.queryByTestId("factory-reset-confirm-modal")).toBeNull();

    // Reopen and cancel via Escape
    fireEvent.click(screen.getByTestId("open-factory-reset-btn"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("factory-reset-confirm-modal")).toBeNull();

    // Reopen and confirm (preserve backups default true)
    fireEvent.click(screen.getByTestId("open-factory-reset-btn"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("confirm-factory-reset-btn"));
    });
    expect(rpcClient.factoryReset).toHaveBeenCalledWith(true);
    expect(refreshStatus).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Local data cleared (backups preserved)");
  });

  it("handles factory reset failure response, throw, and preserveBackups=false", async () => {
    vi.mocked(rpcClient.factoryReset)
      .mockResolvedValueOnce({ ok: false, error: "Permission denied" } as any)
      .mockRejectedValueOnce(new Error("rpc fail"))
      .mockResolvedValueOnce({ ok: true } as any);

    render(<PrivacyDiagnosticsCard refreshStatus={refreshStatus} showToast={showToast} />);
    fireEvent.click(screen.getByTestId("open-factory-reset-btn"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("confirm-factory-reset-btn"));
    });
    expect(screen.getByTestId("privacy-diagnostics-error").textContent).toBe("Permission denied");

    await act(async () => {
      fireEvent.click(screen.getByTestId("confirm-factory-reset-btn"));
    });
    expect(screen.getByTestId("privacy-diagnostics-error").textContent).toBe("Factory reset failed");

    // Toggle preserve backups off and confirm
    const toggle = screen.getByRole("switch");
    fireEvent.click(toggle);
    await act(async () => {
      fireEvent.click(screen.getByTestId("confirm-factory-reset-btn"));
    });
    expect(rpcClient.factoryReset).toHaveBeenLastCalledWith(false);
    expect(showToast).toHaveBeenLastCalledWith("All local data and backups cleared");
  });

  it("renders FactoryResetConfirmModal busy state directly", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const onToggle = vi.fn();
    render(
      <FactoryResetConfirmModal
        isBusy={true}
        preserveBackups={false}
        onTogglePreserveBackups={onToggle}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByTestId("confirm-factory-reset-btn").textContent).toBe("Resetting...");
  });
});
