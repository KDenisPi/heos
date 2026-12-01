import { describe, expect, it } from "vitest";
import { ampSettingsUrl, androidIntentUrl } from "./ampSettings";

describe("amp settings page", () => {
  it("builds the page URL", () => {
    expect(ampSettingsUrl("192.168.1.10")).toBe("https://192.168.1.10/settings/");
  });
  it("builds an Android intent for the default browser", () => {
    expect(androidIntentUrl("https://192.168.1.10/settings/")).toBe(
      "intent://192.168.1.10/settings/#Intent;scheme=https;action=android.intent.action.VIEW;" +
        "S.browser_fallback_url=https%3A%2F%2F192.168.1.10%2Fsettings%2F;end",
    );
  });
});
