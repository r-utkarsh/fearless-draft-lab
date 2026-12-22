/**
 * Real League of Legends champion names (Riot Data Dragon ids and display names) and role tables for the
 * fictional demo league. Only public client data: no GRID records, teams or players.
 */

export type Role = 'Top' | 'Jungle' | 'Mid' | 'Bot' | 'Support';

export const ROLES: Role[] = ['Top', 'Jungle', 'Mid', 'Bot', 'Support'];

/** Data Dragon version written to the demo `champions.json`. */
export const DEMO_CHAMPION_VERSION = '16.23.1';

/** `[Data Dragon id, display name]` for every champion in the client. */
const ENTRIES: [string, string][] = [
  ['Aatrox', 'Aatrox'], ['Ahri', 'Ahri'], ['Akali', 'Akali'], ['Akshan', 'Akshan'], ['Alistar', 'Alistar'],
  ['Ambessa', 'Ambessa'], ['Amumu', 'Amumu'], ['Anivia', 'Anivia'], ['Annie', 'Annie'], ['Aphelios', 'Aphelios'],
  ['Ashe', 'Ashe'], ['AurelionSol', 'Aurelion Sol'], ['Aurora', 'Aurora'], ['Azir', 'Azir'], ['Bard', 'Bard'],
  ['Belveth', "Bel'Veth"], ['Blitzcrank', 'Blitzcrank'], ['Brand', 'Brand'], ['Braum', 'Braum'], ['Briar', 'Briar'],
  ['Caitlyn', 'Caitlyn'], ['Camille', 'Camille'], ['Cassiopeia', 'Cassiopeia'], ['Chogath', "Cho'Gath"], ['Corki', 'Corki'],
  ['Darius', 'Darius'], ['Diana', 'Diana'], ['Draven', 'Draven'], ['DrMundo', 'Dr. Mundo'], ['Ekko', 'Ekko'],
  ['Elise', 'Elise'], ['Evelynn', 'Evelynn'], ['Ezreal', 'Ezreal'], ['Fiddlesticks', 'Fiddlesticks'], ['Fiora', 'Fiora'],
  ['Fizz', 'Fizz'], ['Galio', 'Galio'], ['Gangplank', 'Gangplank'], ['Garen', 'Garen'], ['Gnar', 'Gnar'],
  ['Gragas', 'Gragas'], ['Graves', 'Graves'], ['Gwen', 'Gwen'], ['Hecarim', 'Hecarim'], ['Heimerdinger', 'Heimerdinger'],
  ['Hwei', 'Hwei'], ['Illaoi', 'Illaoi'], ['Irelia', 'Irelia'], ['Ivern', 'Ivern'], ['Janna', 'Janna'],
  ['JarvanIV', 'Jarvan IV'], ['Jax', 'Jax'], ['Jayce', 'Jayce'], ['Jhin', 'Jhin'], ['Jinx', 'Jinx'],
  ['Kaisa', "Kai'Sa"], ['Kalista', 'Kalista'], ['Karma', 'Karma'], ['Karthus', 'Karthus'], ['Kassadin', 'Kassadin'],
  ['Katarina', 'Katarina'], ['Kayle', 'Kayle'], ['Kayn', 'Kayn'], ['Kennen', 'Kennen'], ['Khazix', "Kha'Zix"],
  ['Kindred', 'Kindred'], ['Kled', 'Kled'], ['KogMaw', "Kog'Maw"], ['KSante', "K'Sante"], ['Leblanc', 'LeBlanc'],
  ['LeeSin', 'Lee Sin'], ['Leona', 'Leona'], ['Lillia', 'Lillia'], ['Lissandra', 'Lissandra'], ['Locke', 'Locke'],
  ['Lucian', 'Lucian'], ['Lulu', 'Lulu'], ['Lux', 'Lux'], ['Malphite', 'Malphite'], ['Malzahar', 'Malzahar'],
  ['Maokai', 'Maokai'], ['MasterYi', 'Master Yi'], ['Mel', 'Mel'], ['Milio', 'Milio'], ['MissFortune', 'Miss Fortune'],
  ['MonkeyKing', 'Wukong'], ['Mordekaiser', 'Mordekaiser'], ['Morgana', 'Morgana'], ['Naafiri', 'Naafiri'], ['Nami', 'Nami'],
  ['Nasus', 'Nasus'], ['Nautilus', 'Nautilus'], ['Neeko', 'Neeko'], ['Nidalee', 'Nidalee'], ['Nilah', 'Nilah'],
  ['Nocturne', 'Nocturne'], ['Nunu', 'Nunu & Willump'], ['Olaf', 'Olaf'], ['Orianna', 'Orianna'], ['Ornn', 'Ornn'],
  ['Pantheon', 'Pantheon'], ['Poppy', 'Poppy'], ['Pyke', 'Pyke'], ['Qiyana', 'Qiyana'], ['Quinn', 'Quinn'],
  ['Rakan', 'Rakan'], ['Rammus', 'Rammus'], ['RekSai', "Rek'Sai"], ['Rell', 'Rell'], ['Renata', 'Renata Glasc'],
  ['Renekton', 'Renekton'], ['Rengar', 'Rengar'], ['Riven', 'Riven'], ['Rumble', 'Rumble'], ['Ryze', 'Ryze'],
  ['Samira', 'Samira'], ['Sejuani', 'Sejuani'], ['Senna', 'Senna'], ['Seraphine', 'Seraphine'], ['Sett', 'Sett'],
  ['Shaco', 'Shaco'], ['Shen', 'Shen'], ['Shyvana', 'Shyvana'], ['Singed', 'Singed'], ['Sion', 'Sion'],
  ['Sivir', 'Sivir'], ['Skarner', 'Skarner'], ['Smolder', 'Smolder'], ['Sona', 'Sona'], ['Soraka', 'Soraka'],
  ['Swain', 'Swain'], ['Sylas', 'Sylas'], ['Syndra', 'Syndra'], ['TahmKench', 'Tahm Kench'], ['Taliyah', 'Taliyah'],
  ['Talon', 'Talon'], ['Taric', 'Taric'], ['Teemo', 'Teemo'], ['Thresh', 'Thresh'], ['Tristana', 'Tristana'],
  ['Trundle', 'Trundle'], ['Tryndamere', 'Tryndamere'], ['TwistedFate', 'Twisted Fate'], ['Twitch', 'Twitch'], ['Udyr', 'Udyr'],
  ['Urgot', 'Urgot'], ['Varus', 'Varus'], ['Vayne', 'Vayne'], ['Veigar', 'Veigar'], ['Velkoz', "Vel'Koz"],
  ['Vex', 'Vex'], ['Vi', 'Vi'], ['Viego', 'Viego'], ['Viktor', 'Viktor'], ['Vladimir', 'Vladimir'],
  ['Volibear', 'Volibear'], ['Warwick', 'Warwick'], ['Xayah', 'Xayah'], ['Xerath', 'Xerath'], ['XinZhao', 'Xin Zhao'],
  ['Yasuo', 'Yasuo'], ['Yone', 'Yone'], ['Yorick', 'Yorick'], ['Yunara', 'Yunara'], ['Yuumi', 'Yuumi'],
  ['Zaahen', 'Zaahen'], ['Zac', 'Zac'], ['Zed', 'Zed'], ['Zeri', 'Zeri'], ['Ziggs', 'Ziggs'],
  ['Zilean', 'Zilean'], ['Zoe', 'Zoe'], ['Zyra', 'Zyra'],
];

/** Every champion, sorted by display name, in the trimmed Data Dragon shape. */
export const DEMO_CHAMPIONS: { id: string; name: string }[] = ENTRIES
  .map(([id, name]) => ({ id, name }))
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * Champions that are plausible in each role in pro play, most contested first (the first entries are
 * treated as the role's meta picks). Flex picks appear in more than one role.
 */
export const ROLE_CHAMPIONS: Record<Role, string[]> = {
  Top: [
    "K'Sante", 'Rumble', 'Aatrox', 'Jax', 'Renekton', 'Gnar', 'Ambessa', 'Jayce', 'Gragas', 'Sion',
    'Ornn', 'Camille', 'Gwen', 'Aurora', 'Yone', 'Kennen', 'Skarner', 'Poppy', 'Fiora', 'Gangplank',
    'Riven', 'Darius', 'Mordekaiser', 'Sett', 'Shen', 'Dr. Mundo', 'Urgot', 'Vladimir', 'Irelia', 'Kled',
    'Malphite', "Cho'Gath", 'Volibear', 'Tahm Kench', 'Zac', 'Olaf', 'Kayle', 'Garen', 'Illaoi', 'Yorick',
    'Quinn', 'Teemo', 'Trundle', 'Akali', 'Zaahen',
  ],
  Jungle: [
    'Vi', 'Xin Zhao', 'Wukong', 'Maokai', 'Sejuani', 'Skarner', 'Pantheon', 'Jarvan IV', 'Viego', 'Lee Sin',
    'Nocturne', "Rek'Sai", 'Poppy', 'Trundle', 'Nidalee', 'Kindred', 'Graves', 'Elise', 'Lillia', "Bel'Veth",
    'Briar', "Kha'Zix", 'Rengar', 'Hecarim', 'Diana', 'Ekko', 'Ivern', 'Kayn', 'Nunu & Willump', 'Taliyah',
    'Volibear', 'Zac', 'Udyr', 'Talon', 'Gragas', 'Evelynn', 'Shyvana', 'Amumu', 'Rammus', 'Master Yi',
    'Fiddlesticks', 'Karthus', 'Warwick', 'Shaco',
  ],
  Mid: [
    'Azir', 'Orianna', 'Taliyah', 'Sylas', 'Ahri', 'Yone', 'Aurora', 'Hwei', 'Viktor', 'Syndra',
    'LeBlanc', 'Corki', 'Galio', 'Akali', 'Ryze', 'Tristana', 'Cassiopeia', 'Yasuo', 'Smolder', 'Annie',
    'Mel', 'Twisted Fate', 'Zoe', 'Vex', 'Neeko', 'Lissandra', 'Anivia', 'Aurelion Sol', 'Kassadin', 'Katarina',
    'Qiyana', 'Zed', 'Naafiri', 'Malzahar', 'Veigar', 'Ziggs', 'Akshan', 'Vladimir', 'Jayce', 'Xerath',
    "Vel'Koz", 'Fizz', 'Ekko', 'Talon', 'Diana', 'Locke', 'Lux',
  ],
  Bot: [
    "Kai'Sa", 'Varus', 'Ezreal', 'Xayah', 'Jhin', 'Aphelios', 'Corki', 'Kalista', 'Lucian', 'Ashe',
    'Zeri', 'Caitlyn', 'Smolder', 'Sivir', 'Jinx', 'Draven', 'Miss Fortune', 'Senna', 'Tristana', 'Ziggs',
    "Kog'Maw", 'Twitch', 'Vayne', 'Samira', 'Nilah', 'Yunara', 'Seraphine',
  ],
  Support: [
    'Rell', 'Nautilus', 'Alistar', 'Rakan', 'Braum', 'Leona', 'Renata Glasc', 'Neeko', 'Poppy', 'Lulu',
    'Karma', 'Thresh', 'Bard', 'Milio', 'Nami', 'Seraphine', 'Janna', 'Taric', 'Pyke', 'Blitzcrank',
    'Tahm Kench', 'Maokai', 'Senna', 'Yuumi', 'Soraka', 'Zilean', 'Zyra', 'Lux', 'Morgana', 'Sona',
    'Brand', 'Xerath', "Vel'Koz", 'Mel', 'Hwei',
  ],
};
