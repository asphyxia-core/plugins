# Jubeat Plugin

Jubeat Plugin for Asphyxia Core

# Supported Versions

- prop
- Qubell (tested with L44:J:B:A:2017062001)
- clan (answered with Qubell's handlers, untested)
- Festo
- beyond the Ave. (experimental, tested with L44:J:F:A:2025020500)

Scores are shared by every version (a version only sees the songs and charts it has). The jubeat ID and name
are shared; each version keeps its own settings, items and progress.

# Versions

- V1.0.0 (2021/12/16)
    - Only support normal mode score saving.

- V2.0.0 (2022/08/14)
    - Now Support Festo Final
    - Support hard mode score saving
    - Support Turn Run

- V2.1.0 (2026/09/14)
    - Add jubeat Qubell support (profile, score list, save, shop info) via version-split handlers in `qubell/`
    - Older builds (model date < 2018090000) use the Qubell handlers; festo behaviour is unchanged

- V2.2.0 (2026/11/27)
    - Add jubeat prop support
        - Profile load/save in the prop layout (career, league class, jbox, items, navi, events)
        - Score list (`gametop.get_mdata`, split over its 3 requests) and score saving with ghosts
        - Course mode (`gametop.get_course`) with the Saucer Fulfill base courses and the 5th KAC prop courses
        - Weekly league (`gametop.get_league`): 3 songs per week, top 30% promoted and bottom 30% demoted, absent players demoted every 2 weeks
        - Daily FC challenge songs
    - One jubeat ID and name per card in every version
    - Scores are shared by every version; prop, Qubell and clan only see normal-mode charts of the songs they have
    - Qubell saves from V2.1.0 are moved over on the card's first login
    - clan has its own entry (still answered with Qubell's handlers) and keeps its own data
    - Hit charts list the most played songs on the server
    - Builds older than prop are now refused instead of being answered as Qubell
    - All secret songs are unlocked on prop and Qubell
    - The WebUI profile pages still only show festo data

- V2.3.0 (2026/12/14)
    - Add jubeat beyond the Ave. support (experimental) in `versions/ave2/`, for model dates 2023090000 and later
        - Routes all `_ave2` methods (`shopinfo_ave2`, `gametop_ave2`, `gameend_ave2`, `demodata_ave2`, `lobby_ave2`,
          `recommend_ave2`, `lab_ave2`, `jbox_ave2`, `logger_ave2`, `eaapp`)
        - Profile reuses festo's layout and adds the settings values beyond the Ave. reads
          (`target_type`, `judge_disp`, `random_option`)
        - Adds a placeholder LIGHT CHAT character (definitions in `data/info/lightchat`, progress in
          `player/lightchat`); without it the game crashes before song select on card play
        - Replies for hit chart, song recommendations and event set/get in the layout the game reads;
          empty replies made the game fail or crash
        - Short request/reply logging for every `_ave2` profile call
        - Score saving (`gameend_ave2.regist`) still uses festo's handler
    - festo now only answers model dates before 2023090000
    - Fix TypeScript error on `BigInt` in `handlers/lobby.ts` (CORE type-checks against es2017)

# TODO

- [ ] Customized Turn Run. (Currently can't cuz Jubeat courses limit is 60, need someone to find how to patch it.)

# Credits

- Thanks [asesidaa](https://github.com/asesidaa?tab=repositories) for help!
- And also the other open-soured Jubeat lovers!
