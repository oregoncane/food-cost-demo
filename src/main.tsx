import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import GuideCountPage from "./GuideCountPage";
import OrderGuidePage from "./OrderGuidePage";
import { parseRoute, useHash } from "./route";

function Root() {
  const hash = useHash();
  const route = parseRoute(hash);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.page, hash]);
  if (route.page === "guide") return <OrderGuidePage tab={route.tab} />;
  if (route.page === "count") return <GuideCountPage key={route.scope ?? "auto"} scope={route.scope} />;
  return <App />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
