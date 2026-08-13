import { findByProps, findByStoreName } from "@vendetta/metro";
import { before } from "@vendetta/patcher";
import { storage } from "@vendetta/plugin";
import { showToast } from "@vendetta/ui/toasts";

// Persisted list of hidden guild (server) IDs.
// storage is auto-saved/loaded by Vendetta/Bunny's plugin API.
storage.hiddenGuildIds ??= [];

let unpatch;

// GuildsStore holds getGuilds()/getGuildIds() and is what the
// sidebar's row-generation logic reads from. This is the stable,
// React-Native-safe way to intercept "which guilds get rendered" —
// there is no DOM here, so we go one layer below the UI, at the
// data source the list component consumes.
const GuildsStore = findByStoreName("GuildsStore");

// This module exposes the row/list builder used by the guild list
// component to turn the raw guild collection into the array it
// iterates over when rendering. Prop names come from Discord's
// (unminified-ish) internals and are what Vendetta/Bunny plugins
// conventionally target for this exact use case.
const GuildListUtils = findByProps("getGuildsTree", "getRows") 
  ?? findByProps("getRows"); // fallback in case props differ across builds

function guildPassesFilter(guildOrId) {
  const id = typeof guildOrId === "string" ? guildOrId : guildOrId?.id;
  return !storage.hiddenGuildIds.includes(id);
}

function patchRowsArray(rows) {
  if (!Array.isArray(rows)) return rows;
  return rows.filter((row) => {
    // Row objects in the guild list tree typically carry a `.guild`
    // (object) or `.id` (string) depending on row type (guild vs folder vs DM).
    if (row?.guild?.id) return guildPassesFilter(row.guild.id);
    if (row?.id) return guildPassesFilter(row.id);
    return true; // don't touch rows we don't recognize (folders, headers, etc.)
  });
}

export function onLoad() {
  if (!GuildListUtils?.getRows) {
    showToast("GuildHider: could not locate guild list module, plugin inactive.");
    return;
  }

  // patcher.after on getRows: let Discord build its normal row list,
  // then strip out any rows whose guild ID is in our hidden set
  // before it reaches the renderer.
  unpatch = before("getRows", GuildListUtils, (args) => {
    // before-patch used only to no-op here; real filtering happens via `after`
    // pattern below — kept both approaches available depending on which
    // hook plugin authors prefer. We use `after` for correctness since we
    // need the *computed* rows, not the raw args.
  });

  // Replace with an `after` patch (this is the one that actually runs):
  unpatch = require("@vendetta/patcher").after(
    "getRows",
    GuildListUtils,
    (_args, res) => patchRowsArray(res)
  );
}

export function onUnload() {
  unpatch?.();
}

// --- Simple settings API so the user can add/remove hidden guild IDs ---
// Exposed for a settings screen (Vendetta/Bunny plugin settings render
// a React component from `settings` export, wired up separately in
// a full plugin — omitted here for brevity, but storage.hiddenGuildIds
// can be mutated directly, e.g.:
//
// storage.hiddenGuildIds.push("123456789012345678");
// storage.hiddenGuildIds = storage.hiddenGuildIds.filter(id => id !== "...");