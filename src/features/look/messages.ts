import { message, nothing } from "../../core/messages";

/** The popup to the page: load again. */
export const pageAgain = /* @__PURE__ */ message("rx-again", { from: "worker", input: nothing });
