// The applications' marks from the pinned copy of the suite's look (src/design/marks/<client id>.svg,
// scripts/sync-design.mjs), for the app switcher's tiles. Served by the app itself: the CSP allows images from 'self' only.
import diAdmin from "@/design/marks/di-admin.svg";
import diAgentFactory from "@/design/marks/di-agent-factory.svg";
import diAiRegistry from "@/design/marks/di-ai-registry.svg";
import diAssistant from "@/design/marks/di-assistant.svg";
import diChannels from "@/design/marks/di-channels.svg";
import diDecision from "@/design/marks/di-decision.svg";
import diDefinition from "@/design/marks/di-definition.svg";
import diKnowledge from "@/design/marks/di-knowledge.svg";
import diQuality from "@/design/marks/di-quality.svg";
import diRelease from "@/design/marks/di-release.svg";
import diReleaseControl from "@/design/marks/di-release-control.svg";
import diTeam from "@/design/marks/di-team.svg";
import sprintdeck from "@/design/marks/sprintdeck.svg";

/** Mark URL by client id; an application without a mark shows its initials. */
export const MARKS: Record<string, string> = {
  "di-admin": diAdmin.src,
  "di-agent-factory": diAgentFactory.src,
  "di-ai-registry": diAiRegistry.src,
  "di-assistant": diAssistant.src,
  "di-channels": diChannels.src,
  "di-decision": diDecision.src,
  "di-definition": diDefinition.src,
  "di-knowledge": diKnowledge.src,
  "di-quality": diQuality.src,
  "di-release": diRelease.src,
  "di-release-control": diReleaseControl.src,
  "di-team": diTeam.src,
  "sprintdeck": sprintdeck.src,
};
