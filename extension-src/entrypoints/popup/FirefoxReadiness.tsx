import { useCallback, useEffect, useRef, useState } from "react";
import { browser } from "wxt/browser";
import { t } from "../../i18n";
import { sendMessage, type NativeStatus } from "./api";

type FirefoxStatus = {
  ready?: boolean;
  configured?: boolean;
  detectedPort?: number | null;
  launchRequired?: boolean;
  defaultPort?: number;
};

const ALL_URLS_ORIGIN = "<all_urls>";

export default function FirefoxReadiness({ status }: { status: NativeStatus }): React.JSX.Element | null {
  const isFirefox = browser.runtime.getURL("/").startsWith("moz-extension:");
  const [hostPermGranted, setHostPermGranted] = useState<boolean | null>(null);
  const [permBusy, setPermBusy] = useState(false);
  const [permFeedback, setPermFeedback] = useState("");
  const [firefoxStatus, setFirefoxStatus] = useState<FirefoxStatus | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [restartFeedback, setRestartFeedback] = useState("");
  const pollingRef = useRef(false);

  const checkHostPermission = useCallback(async () => {
    if (!isFirefox || typeof browser.permissions?.contains !== "function") return;
    try {
      const granted = await browser.permissions.contains({ origins: [ALL_URLS_ORIGIN] });
      setHostPermGranted(granted);
    } catch {
      setHostPermGranted(null);
    }
  }, [isFirefox]);

  const refreshFirefoxStatus = useCallback(async () => {
    if (!isFirefox || status.state !== "connected" || pollingRef.current) return;
    pollingRef.current = true;
    try {
      const response = await sendMessage<{ result?: FirefoxStatus }>({ type: "GET_FIREFOX_STATUS" });
      if (response?.result) setFirefoxStatus(response.result);
    } catch {
      /* Preserve last known status across transient startup timeouts. */
    } finally {
      pollingRef.current = false;
    }
  }, [isFirefox, status.state]);

  useEffect(() => {
    void checkHostPermission();
  }, [checkHostPermission]);

  useEffect(() => {
    if (!isFirefox || status.state !== "connected") {
      setFirefoxStatus(null);
      return;
    }
    void refreshFirefoxStatus();
  }, [isFirefox, refreshFirefoxStatus, status.state]);

  useEffect(() => {
    if (!isFirefox || status.state !== "connected" || restarting) return undefined;
    if (firefoxStatus !== null && firefoxStatus.launchRequired !== true) return undefined;
    const timer = window.setInterval(() => void refreshFirefoxStatus(), 1500);
    return () => window.clearInterval(timer);
  }, [firefoxStatus, isFirefox, refreshFirefoxStatus, restarting, status.state]);

  if (!isFirefox) return null;
  const needsPermission = hostPermGranted === false;
  const needsBidi = status.state === "connected" && firefoxStatus?.launchRequired === true;
  if (!needsPermission && !needsBidi && !permFeedback && !restartFeedback) return null;

  async function grantHostPermission() {
    if (typeof browser.permissions?.request !== "function") return;
    setPermBusy(true);
    setPermFeedback("");
    try {
      const granted = await browser.permissions.request({ origins: [ALL_URLS_ORIGIN] });
      setHostPermGranted(granted);
      setPermFeedback(t(granted ? "firefoxPermGranted" : "firefoxPermDenied"));
    } catch {
      setPermFeedback(t("firefoxPermDenied"));
    } finally {
      setPermBusy(false);
    }
  }

  async function restartFirefox() {
    setRestarting(true);
    setRestartFeedback("");
    try {
      const response = await sendMessage<{ result?: { relaunching?: boolean }; error?: string }>({ type: "RELAUNCH_FIREFOX_DEBUG" });
      if (response?.result?.relaunching) {
        setRestartFeedback(t("firefoxBidiRestarted"));
      } else {
        setRestartFeedback(response?.error ?? t("firefoxBidiFailed"));
        setRestarting(false);
      }
    } catch {
      setRestartFeedback(t("firefoxBidiFailed"));
      setRestarting(false);
    }
  }

  return <section className="firefox-readiness" aria-label={t("firefoxBidiTitle")}>
    {(needsPermission || permFeedback) && <div className="firefox-readiness-item">
      <div><strong>{t("firefoxPermTitle")}</strong><p className="muted">{t("firefoxPermBody")}</p></div>
      {needsPermission && <button type="button" className="button button-prepare" disabled={permBusy} onClick={() => void grantHostPermission()}>{t("firefoxPermGrant")}</button>}
      {permFeedback && <p className="feedback" role="status">{permFeedback}</p>}
    </div>}
    {(needsBidi || restartFeedback) && <div className="firefox-readiness-item">
      <div><strong>{t("firefoxBidiTitle")}</strong><p className="muted">{t("firefoxBidiBody")}</p></div>
      {needsBidi && <button type="button" className="button button-prepare" disabled={restarting} onClick={() => void restartFirefox()}>{t(restarting ? "firefoxBidiRestarting" : "firefoxBidiRestart")}</button>}
      {restartFeedback && <p className="feedback" role="status">{restartFeedback}</p>}
    </div>}
  </section>;
}
