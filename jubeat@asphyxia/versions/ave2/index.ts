import { GameVersion, VersionInfo } from "../types";
import * as lobby from "../../handlers/lobby";
import { getProfile, Getinfo, loadScore, Meeting } from "../festo/load";
import { saveProfile } from "../festo/save";
import { festoInfo } from "../festo/info";

/**
 * jubeat beyond the Ave. (EXPERIMENTAL)
 *
 * beyond the Ave. calls the same methods as festo, but with "_ave2" in every
 * module name (shopinfo_ave2.regist, gametop_ave2.get_pdata, ...).
 *
 * Status:
 * - shopinfo_ave2.regist / gametop_ave2.get_info: answered so the game sees
 *   e-amusement as online and asks for a card.
 * - profile: festo's layout plus the settings values beyond the Ave.
 *   reads (target_type, judge_disp, random_option).
 * - scores: festo's layout, not yet confirmed.
 *
 * Model dates: beyond the Ave. was released 2023-09-20. Builds from
 * 2023090000 on are answered here; Ave. (_ave methods) is not handled yet.
 */
const version: VersionInfo = { id: 12, name: "beyond the Ave.", from: 2023090000, until: Infinity };

/** Short summary for the console: node names only, two levels deep. */
const outline = (value: any, depth = 0): string => {
  if (value === null || typeof value !== "object" || Array.isArray(value) || depth > 1) return "";
  return Object.keys(value)
    .filter((k) => k !== "@attr" && k !== "@content")
    .map((k) => {
      const inner = outline(value[k], depth + 1);
      return inner ? `${k}{${inner}}` : k;
    })
    .join(" ");
};

/** Logs the request and a one-line outline of the reply. */
const logged = (method: string, handler: EamusePluginRoute): EamusePluginRoute => (info, data, send) => {
  console.log(`[jubeat] ave2 ${method} from ${info.model}`);
  const proxy = Object.create(send);
  proxy.object = (content: any, options?: any) => {
    console.log(`[jubeat] ave2 ${method} -> ${outline(content)}`);
    return send.object(content, options);
  };
  proxy.deny = () => {
    console.log(`[jubeat] ave2 ${method} -> DENY`);
    return send.deny();
  };
  return handler(info, data, proxy);
};

/**
 * LIGHT CHAT (beyond the Ave.'s unlock system).
 *
 * With a card in, the game builds a list of LIGHT CHAT characters before
 * song select and crashes ("invalid vector<T> subscript") if the list is
 * empty. It needs two things, both worked out from jubeat.dll:
 *
 * 1. Definitions, in data/info/lightchat (read with the info block):
 *    map_list / <map id> / event_list / <event id>
 *      event_type s32 (1 = normal character), stime/etime u64, is_open bool,
 *      hint str, unlock_text str, condition_list (optional),
 *      section_list / <section id>: tube_text (6 hex digits, the jwatt
 *        gauge layout; must not be all zero), required_jwatt, reward_type,
 *      reward_param, dialogue, mission_list (optional)
 * 2. The player's progress, in data/player/lightchat:
 *    current_map_id s32, current_event_id s32,
 *    map_list / <map id>: tune_count s32, last_daily_bonus_time u64,
 *      event_list / <event id>: display_state s32, condition_list,
 *        section_list / <section id>: acquired_jwatt s32, is_cleared bool
 *
 * An event is offered when it is open, has no unmet conditions and its last
 * section is not cleared. Every map, event and section in the progress must
 * also exist in the definitions, or it is skipped.
 *
 * This is a single placeholder character (map 1, event 1, one section) so
 * that card play works. It does not reproduce the real unlock content.
 */
declare const BigInt: any; // CORE typecheck targets es2017
const LC_END_TIME = BigInt("4102444800000"); // 2100-01-01 in ms

const lightchatInfo = () => ({
  map_list: {
    map: K.ATTR(
      { id: "1" },
      {
        event_list: {
          event: K.ATTR(
            { id: "1" },
            {
              event_type: K.ITEM("s32", 1),
              stime: K.ITEM("u64", BigInt(0)),
              etime: K.ITEM("u64", LC_END_TIME),
              is_open: K.ITEM("bool", true),
              hint: K.ITEM("str", ""),
              unlock_text: K.ITEM("str", ""),
              condition_list: {},
              section_list: {
                section: K.ATTR(
                  { id: "1" },
                  {
                    // 6 hex digits = 12 gauge tubes, 2 bits each (0 = none,
                    // 1/2/3 = 1/2/4 units). All-zero divides by zero in the
                    // result screen. "555555" = 12 tubes of 1 unit.
                    tube_text: K.ITEM("str", "555555"),
                    required_jwatt: K.ITEM("s32", 1000),
                    reward_type: K.ITEM("s32", 0),
                    reward_param: K.ITEM("s32", 0),
                    dialogue: K.ITEM("str", ""),
                    mission_list: {},
                  }
                ),
              },
            }
          ),
        },
      }
    ),
  },
});

const lightchatPlayer = () => ({
  current_map_id: K.ITEM("s32", -1),
  current_event_id: K.ITEM("s32", -1),
  map_list: {
    map: K.ATTR(
      { id: "1" },
      {
        tune_count: K.ITEM("s32", 0),
        last_daily_bonus_time: K.ITEM("u64", BigInt(0)),
        event_list: {
          event: K.ATTR(
            { id: "1" },
            {
              display_state: K.ITEM("s32", 1),
              condition_list: {},
              section_list: {
                section: K.ATTR(
                  { id: "1" },
                  {
                    acquired_jwatt: K.ITEM("s32", 0),
                    is_cleared: K.ITEM("bool", false),
                    mission_list: {},
                  }
                ),
              },
            }
          ),
        },
      }
    ),
  },
});

/**
 * Fixes festo's profile reply for beyond the Ave.
 *
 * Worked out from the game's profile reader (jubeat.dll, the receiver of
 * gametop_ave2.get_pdata / regist): every value it reads must exist with
 * the right type, or the reader flags an error and rejects the whole reply
 * ("receiver returns failure"). festo's reply lacks three values in
 * player/last/settings that beyond the Ave. reads.
 *
 * smith_street, born and stamp are optional: the game accepts them
 * missing, but rejects them present and empty. They are left out.
 * lightchat is required for card play; see the LIGHT CHAT notes above.
 */
const withAve2Player = (handler: EamusePluginRoute): EamusePluginRoute => (info, data, send) => {
  const proxy = Object.create(send);
  proxy.object = (content: any, options?: any) => {
    const player = content?.data?.player;
    if (player) {
      const settings = player.last?.settings;
      if (settings) {
        if (!settings.target_type) settings.target_type = K.ITEM("s32", 0);
        if (!settings.judge_disp) settings.judge_disp = K.ITEM("s8", 0);
        if (!settings.random_option) settings.random_option = K.ITEM("s8", 0);
      }
      player.info = player.info || {};
      if (!player.info.inherit) player.info.inherit = K.ITEM("bool", false);
      player.lightchat = lightchatPlayer();
    }
    if (content?.data?.info) content.data.info.lightchat = lightchatInfo();
    return send.object(content, options);
  };
  return handler(info, data, proxy);
};

/**
 * Empty hit chart. The game reads data/update (str) and the count@
 * attribute of hitchart_lic and hitchart_org; without them it rejects the reply.
 */
const hitchart: EamusePluginRoute = (info, data, send) =>
  send.object(
    {
      data: {
        update: K.ITEM("str", "0"),
        hitchart_lic: K.ATTR({ count: "0" }),
        hitchart_org: K.ATTR({ count: "0" }),
      },
    },
    { compress: true }
  );

/** shopinfo_ave2.regist: registers the cabinet; without it e-amusement shows as offline. */
const shopInfo: EamusePluginRoute = (info, data, send) => {
  const locId = $(data).element("shop").content("locationid") || "JP-1";
  return send.object(
    {
      data: {
        cabid: K.ITEM("u32", 1),
        locationid: K.ITEM("str", locId),
        tax_phase: K.ITEM("u8", 0),
        facility: {
          exist: K.ITEM("u32", 0),
        },
        ...festoInfo(),
      },
    },
    { compress: true }
  );
};

/** Empty news list. */
const news: EamusePluginRoute = (info, data, send) =>
  send.object({ data: { officialnews: K.ATTR({ count: "0" }) } }, { compress: true });

/**
 * recommend_ave2.get_recommend: the game reads data/player/music_list
 * (music entries with order@, music_id s32, seq s8). An empty reply makes
 * the receiver fail, and the game then crashes. An empty list is accepted.
 */
const recommend: EamusePluginRoute = (info, data, send) =>
  send.object({ data: { player: { music_list: {} } } }, { compress: true });

/** Finds the first "type" value anywhere in the request (s8). */
const findType = (node: any): number | null => {
  if (!node || typeof node !== "object") return null;
  if (node.type && node.type["@content"] !== undefined) {
    const c = node.type["@content"];
    return Number(Array.isArray(c) ? c[0] : c);
  }
  for (const k of Object.keys(node)) {
    if (k === "@attr" || k === "@content") continue;
    const t = findType(node[k]);
    if (t !== null) return t;
  }
  return null;
};

/**
 * gameend_ave2.set_event / gametop_ave2.get_event: the game reads a "type"
 * (s8) from the reply and fails if it is missing or not the expected event
 * type. Echo the type the game asked for.
 */
const echoEventType: EamusePluginRoute = (info, data, send) => {
  const type = findType(data);
  return send.object(type === null ? {} : { type: K.ITEM("s8", type) });
};

export const Ave2: GameVersion = {
  ...version,
  routes: {
    "shopinfo_ave2.regist": logged("shopinfo_ave2.regist", shopInfo),
    "gametop_ave2.get_info": logged("gametop_ave2.get_info", Getinfo),

    // Profile (festo layout, experimental)
    "gametop_ave2.regist": logged("gametop_ave2.regist", withAve2Player(getProfile)),
    "gametop_ave2.get_pdata": logged("gametop_ave2.get_pdata", withAve2Player(getProfile)),
    "gameend_ave2.regist": logged("gameend_ave2.regist", saveProfile),
    "gameend_ave2.final": true,
    "gameend_ave2.set_event": logged("gameend_ave2.set_event", echoEventType),

    // Scores (festo layout, experimental)
    "gametop_ave2.get_mdata": logged("gametop_ave2.get_mdata", loadScore),
    "gametop_ave2.get_event": logged("gametop_ave2.get_event", echoEventType),

    // Matching
    "gametop_ave2.get_meeting": Meeting,
    "lobby_ave2.check": lobby.Check,
    "lobby_ave2.entry": lobby.Entry,
    "lobby_ave2.refresh": lobby.Refresh,
    "lobby_ave2.report": lobby.Report,

    // Attract and extras
    "demodata_ave2.get_news": news,
    "demodata_ave2.get_data": true,
    "demodata_ave2.get_hitchart": logged("demodata_ave2.get_hitchart", hitchart),
    "demodata_ave2.get_jbox_list": true,
    "demodata_ave2.get_jbox_image": true,
    "demodata_ave2.get_info": true,
    "recommend_ave2.get_recommend": logged("recommend_ave2.get_recommend", recommend),
    "logger_ave2.report": true,
    "lab_ave2.get_fumen": true,
    "lab_ave2.get_ranking": true,
    "lab_ave2.set_music_result": true,
    "jbox_ave2.get_list": true,
    "jbox_ave2.confirm": true,
    "jbox_ave2.get_image": true,
    "jbox_ave2.get_agreement": true,
    "jbox_ave2.set_agreement": true,
    "eaapp.ss_music_result": true,
  },
};
