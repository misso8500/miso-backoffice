import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AuthGate from "./AuthGate";
import "./design/tokens.css";
import "./styles.css";
import { readPortalHash } from "../shared/portal-bookmarklet.mjs";

// 장기요양정보시스템 북마크가 넘긴 공지(#portal=…)는 화면 이동이 주소를 바꾸기 전에 꺼내 두고, 주소에서는 지운다.
const portalRows = readPortalHash(window.location.hash);
if (portalRows) {
  sessionStorage.setItem("miso.portalImport", JSON.stringify(portalRows));
  history.replaceState(history.state, "", window.location.pathname + window.location.search);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthGate />
  </StrictMode>
);
