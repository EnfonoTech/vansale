import { describe, expect, it } from "vitest";
import type { NewRequest } from "@/api/vehicle";
import { MAX_PHOTOS, kmText, requestProblem, requestTone, stampText, trackerStatus } from "../rules";

const ready: NewRequest = {
  vehicle: "ABC 1234",
  request_type: "Repair",
  priority: "Normal",
  description: "Brakes squeal",
  odometer: "",
};

describe("requestProblem", () => {
  it("lets a complete request go", () => {
    expect(requestProblem(ready, 0)).toBeNull();
    expect(requestProblem({ ...ready, odometer: " 125400 " }, MAX_PHOTOS)).toBeNull();
  });

  it("needs a vehicle, a type and what is wrong", () => {
    expect(requestProblem({ ...ready, vehicle: "" }, 0)).toBe("vehicle");
    expect(requestProblem({ ...ready, request_type: "" }, 0)).toBe("type");
    expect(requestProblem({ ...ready, description: "   " }, 0)).toBe("description");
  });

  it("takes the odometer only as whole kilometres", () => {
    for (const odometer of ["-5", "12.5", "12 km", "1e5", "1234567890"]) {
      expect(requestProblem({ ...ready, odometer }, 0), odometer).toBe("odometer");
    }
  });

  it("takes at most the photos the fleet app accepts", () => {
    expect(requestProblem(ready, MAX_PHOTOS + 1)).toBe("photos");
  });
});

describe("requestTone", () => {
  it("gives each status its colour and a closed one none", () => {
    expect(requestTone("Open")).toBe("info");
    expect(requestTone("Approved")).toBe("primary");
    expect(requestTone("In Progress")).toBe("warning");
    expect(requestTone("Completed")).toBe("success");
    expect(requestTone("Rejected")).toBe("danger");
    expect(requestTone("Cancelled")).toBeUndefined();
    expect(requestTone("Something new")).toBeUndefined();
  });
});

describe("trackerStatus", () => {
  it("is nothing for a vehicle without a tracker", () => {
    expect(trackerStatus("")).toBeNull();
  });

  it("words and colours the statuses the fleet app gives", () => {
    expect(trackerStatus("Moving")).toEqual({ key: "vehicle.tracker.moving", text: "Moving", tone: "success" });
    expect(trackerStatus("Unknown IMEI")?.tone).toBe("danger");
    expect(trackerStatus("Sync Late")?.key).toBe("vehicle.tracker.syncLate");
  });

  it("shows a status it does not know as the server sent it", () => {
    expect(trackerStatus("Towed")).toEqual({ key: null, text: "Towed", tone: undefined });
  });
});

describe("stampText", () => {
  it("shows a site-clock stamp and a bare date in the phone's clock", () => {
    const stamp = stampText("2026-12-10 09:15:00", "en-GB");
    expect(stamp).toContain("10 Dec 2026");
    expect(stamp).toContain("09:15");
    expect(stampText("2026-12-10", "en-GB", false)).toBe("10 Dec 2026");
  });

  it("is empty when there is no stamp or it cannot be read", () => {
    expect(stampText("", "en-GB")).toBe("");
    expect(stampText(null)).toBe("");
    expect(stampText("soon")).toBe("");
  });
});

describe("kmText", () => {
  it("keeps one decimal at most", () => {
    expect(kmText(1234.56, "en-US")).toBe("1,234.6");
    expect(kmText(0, "en-US")).toBe("0");
    expect(kmText(null, "en-US")).toBe("0");
  });
});
