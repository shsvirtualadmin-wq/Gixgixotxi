import { useId } from "react";
export const choices = {
  Outfits: ["Graduate", "Medic", "Engineer", "Explorer", "Campus", "Cricket"],
  Tops: ["Hoodie", "Lab coat", "Overalls", "Space suit", "Varsity", "Jersey"],
  Bottoms: ["Denim", "Scrubs", "Cargo", "Moon boots", "Shorts", "Whites"],
  Hair: ["None", "Fringe", "Waves", "Spikes", "Bob", "Curls"],
  Face: ["Smile", "Laugh", "Blush", "Cool", "Freckles", "Surprised"],
  Eyes: ["Bright", "Wink", "Joy", "Sleepy", "Glasses", "Stars"],
  Body: [
    "#fffaff",
    "#ffdfa0",
    "#adf0e3",
    "#c2baff",
    "#ffaabe",
    "#90d4ff",
    "#bf855f",
    "#ff9955",
    "#a9dc79",
    "#bcc3da",
    "#f3b3ff",
    "#7f83ac",
  ],
  "Facial hair": ["None", "Moustache", "Goatee", "Beard"],
  Hats: ["Graduation", "None", "Hard hat", "Headphones", "Cap", "Crown"],
  "Right hand": ["None", "Book", "Pencil", "Flask", "Flag", "Cricket bat"],
  "Left hand": ["None", "Book", "Pencil", "Flask", "Flag", "Cricket bat"],
  Background: [
    "#6945ef",
    "#191636",
    "#157578",
    "#d95b73",
    "#396fc7",
    "#ef9936",
    "#ae4aac",
    "#45516c",
    "#327b50",
    "#f5d5ff",
    "#a0defa",
    "#ffedca",
  ],
};
export type Category = keyof typeof choices;
export type Look = Record<Category, number>;
export const start: Look = {
  Outfits: 0,
  Tops: 0,
  Bottoms: 0,
  Hair: 0,
  Face: 0,
  Eyes: 0,
  Body: 0,
  "Facial hair": 0,
  Hats: 0,
  "Right hand": 1,
  "Left hand": 0,
  Background: 0,
};
export function pick(a: Look, k: Category, i: number): Look {
  if (k === "Outfits")
    return {
      ...a,
      Tops: i,
      Bottoms: i,
      Hats: [0, 1, 2, 3, 4, 4][i],
      "Right hand": [1, 3, 2, 0, 1, 5][i],
      "Left hand": 0,
      Outfits: i,
    };
  return {
    ...a,
    [k]: i,
    ...(["Tops", "Bottoms", "Hats", "Right hand", "Left hand"].includes(k)
      ? { Outfits: -1 }
      : {}),
  };
}
function prop(i: number) {
  return [
    null,
    <g>
      <rect x="-16" y="-22" width="32" height="42" rx="4" fill="#7344e7" />
      <path d="M-11 -20v36M-8 -13h17" stroke="#fff" />
      <path d="M-12 15H14" stroke="white" strokeWidth="5" />
    </g>,
    <g>
      <path d="M-7 20v-52L0 -48 7 -32V20Z" fill="#ffb52b" />
      <path d="M-7 -32L0 -48 7 -32Z" fill="#ffe3b0" />
      <path d="M-7 10H7v10H-7Z" fill="#ff8da1" />
    </g>,
    <g>
      <path
        d="M-6 -28H6v18L19 12Q22 20 11 20H-11Q-22 20 -19 12L-6 -10Z"
        fill="#d0f8ff"
      />
      <path
        d="M-10 0Q0 5 10 0L17 13Q18 18 11 18H-11Q-18 18 -17 13Z"
        stroke="none"
        fill="#0db5aa"
      />
      <path d="M-9 -28H9" />
    </g>,
    <g>
      <path d="M0 22V-64" />
      <path d="M0 -62H40v28H0Z" fill="white" />
      <path d="M0 -62H31v28H0Z" fill="#006641" stroke="none" />
      <path
        d="M17 -56A9 9 0 1 0 25 -44A8 8 0 0 1 17 -56"
        fill="white"
        stroke="none"
      />
      <path d="M21 -54v5M19 -52h5" stroke="white" strokeWidth="1.6" />
    </g>,
    <g>
      <path
        d="M-3 19V-10L-10 -16V-57Q0 -62 10 -57V-16L3 -10V19Z"
        fill="#ffd195"
      />
      <path d="M-9 -42H9" stroke="#df5454" strokeWidth="7" />
    </g>,
  ][i];
}
export function Bodi({
  look: a,
  wide = false,
  transparent = false,
}: {
  look: Look;
  wide?: boolean;
  transparent?: boolean;
}) {
  const id = "bodi" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const ink = "#231646",
    fur = choices.Body[a.Body],
    shirt = ["#7146ee", "#fafbff", "#ffa72e", "#eef3ff", "#263772", "#128361"][
      a.Tops
    ],
    pants = ["#49416f", "#16a59d", "#2366a0", "#e4eaff", "#b47843", "#fff"][
      a.Bottoms
    ],
    hair = "#472845",
    gold = "#ffb61d";
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      viewBox={wide ? "0 0 960 320" : "0 0 320 320"}
      width={wide ? 960 : 320}
      height="320"
    >
      <defs>
        <radialGradient id={id+"fur"} cx="36%" cy="29%" r="76%">
          <stop stopColor="#fff" />
          <stop offset=".54" stopColor={fur} />
          <stop offset=".86" stopColor={fur} />
          <stop offset="1" stopColor="#9582be" />
        </radialGradient>
        <linearGradient id={id+"coat"} x2=".85" y2=".6">
          <stop stopColor="#362459" />
          <stop offset=".28" stopColor={shirt} />
          <stop offset=".76" stopColor={shirt} />
          <stop offset="1" stopColor="#392768" />
        </linearGradient>
        <linearGradient id={id+"cap"} x2=".35" y2="1">
          <stop stopColor="#a982ff" />
          <stop offset=".52" stopColor="#5d28c8" />
          <stop offset="1" stopColor="#281453" />
        </linearGradient>
      </defs>
      {!transparent && <rect data-backdrop=""
        width={wide ? 960 : 320}
        height="320"
        fill={choices.Background[a.Background]}
      />}
      <g transform={wide ? "translate(490 0)" : "translate(0 0)"}>
        {!transparent && [126, 170, 225, 296, 380, 475, 580].map((r) => (
          <circle data-backdrop=""
            key={r}
            cx="160"
            cy="160"
            r={r}
            fill="none"
            stroke="white"
            strokeOpacity=".15"
            strokeWidth="2"
          />
        ))}
        <ellipse
          cx="160"
          cy="281"
          rx="70"
          ry="9"
          fill="#21104e"
          opacity=".24"
        />
        <g
          stroke={ink}
          strokeWidth="4"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          {[-1, 1].map((side) => (
            <g
              key={side}
              transform={
                side === 1 ? "translate(0 0)" : "translate(320 0) scale(-1 1)"
              }
            >
              <g transform={side === 1 ? "translate(1 -7) rotate(-13 178 236)" : "rotate(6 178 236)"}>
              <rect x="161" y="228" width="34" height="46" rx="15" fill={fur} />
              <path
                d={
                  a.Bottoms === 4
                    ? "M158 222H197V247H158Z"
                    : "M158 222H197V264H161Z"
                }
                fill={pants}
              />
              <path
                d="M162 262Q199 254 206 272Q209 283 190 282H172Q159 282 162 262"
                fill={a.Bottoms === 3 ? "#f58432" : "#fff"}
              />
              <path d="M188 264l-3 5M195 265l-3 5" />
              </g>
              <g transform={side === 1 ? "rotate(-6 202 187)" : "rotate(11 202 187)"}>
              <path
                d="M190 177Q220 171 228 198Q238 222 214 225Q194 226 186 207Z"
                fill={shirt}
              />
              <g transform="translate(226 210) rotate(15)">
                {prop(a[side === 1 ? "Left hand" : "Right hand"])}
              </g>
              <path d="M205 219Q218 223 231 216Q237 244 218 245Q206 243 205 219Z" fill={fur} />
              </g>
            </g>
          ))}
          <path
            d="M119 173Q160 155 201 173Q220 207 206 235Q166 256 112 231Q104 201 119 173Z"
            fill={"url(#"+id+"coat)"}
          />
          {
            [
              <path
                d="M146 186v20M174 186v20M134 226l8 -10H178L186 226"
                stroke="white"
                fill="none"
              />,
              <g>
                <path d="M137 182L160 222L183 182M160 222v14" fill="#11aba2" />
                <path
                  d="M185 207v15M178 214h14"
                  stroke="#d32a54"
                  strokeWidth="5"
                />
              </g>,
              <path
                d="M129 182v32H115v18Q160 248 205 232v-18H191V182H179V201H141V182Z"
                fill="#3269ac"
              />,
              <g>
                <rect
                  x="136"
                  y="195"
                  width="48"
                  height="32"
                  rx="6"
                  fill="#a3c7ff"
                />
                <path d="M146 206H173M147 217h8" stroke="#6231ce" />
              </g>,
              <path
                d="M160 184v52M174 201v22H184Q197 217 186 212Q195 201 174 201M175 212h10"
                stroke="white"
                fill="none"
              />,
              <path
                d="M132 182L160 210L188 182"
                fill="none"
                stroke="#ffe16f"
                strokeWidth="8"
              />,
            ][a.Tops]
          }
          <path d="M119 228Q164 245 204 232" stroke="#211342" strokeOpacity=".32" fill="none" />
          <g transform="translate(5 -2) rotate(-7 160 125)">
          <path d="M115 176Q160 208 205 176L205 186Q160 214 115 186Z" fill="#251345" opacity=".3" stroke="none" />
          <path
            d="M76 98Q57 88 57 64Q87 81 108 67Q160 41 211 68Q236 82 255 65Q256 88 240 99C278 226 31 224 76 98Z"
            fill={"url(#"+id+"fur)"}
          />
          <g transform="translate(24 -1) scale(.94 1)">
          <path
            d="M160 110C126 68 77 107 97 150Q160 203 223 150C243 107 194 68 160 110"
            stroke="none"
            fill="white"
            fillOpacity=".64"
          />
          {[-1, 1].map((d) => (
            <g key={d} transform={`translate(${160 + d * 34} 128)`}>
              {a.Eyes === 2 || (a.Eyes === 1 && d > 0) ? (
                <path d="M-12 3Q0 -14 12 3" strokeWidth="6" fill="none" />
              ) : a.Eyes === 3 ? (
                <path d="M-12 0Q0 10 12 0" fill="none" />
              ) : a.Eyes === 5 ? (
                <path
                  d="M0 -16L5 -5L17 -4L8 5L10 16L0 10L-10 16L-8 5L-17 -4L-5 -5Z"
                  fill={gold}
                />
              ) : (
                <g stroke="none">
                  <ellipse rx="14" ry="18" fill="#321568" />
                  <ellipse cy="9" rx="10" ry="7" fill="#8542e7" />
                  <circle cx="-4" cy="-7" r="6" fill="white" />
                  <circle cx="6" cy="4" r="3" fill="white" />
                </g>
              )}
              <ellipse
                cx={d * 15}
                cy="23"
                rx={a.Face === 2 ? 15 : 9}
                ry={a.Face === 2 ? 8 : 4}
                fill="#ff87b4"
                stroke="none"
                opacity=".7"
              />
              {a.Face === 4 && <path d="M-7 22h1M0 25h1M7 22h1" />}
            </g>
          ))}
          {(a.Eyes === 4 || a.Face === 3) && (
            <g fill={a.Face === 3 ? ink : "none"} strokeWidth="5">
              <circle cx="126" cy="128" r="23" />
              <circle cx="194" cy="128" r="23" />
              <path d="M149 126Q160 120 171 126" />
            </g>
          )}
          {a.Face === 5 ? (
            <ellipse cx="160" cy="153" rx="8" ry="12" fill={gold} />
          ) : (
            <path
              d={
                a.Face === 1
                  ? "M143 145Q160 159 177 145Q160 189 143 145"
                  : "M147 146Q160 134 173 146Q160 168 147 146"
              }
              fill={gold}
            />
          )}
          {[
            null,
            <path d="M160 159Q149 151 134 164Q151 172 160 163Q169 172 186 164Q171 151 160 159" />,
            <path d="M149 165Q160 172 171 165L160 184Z" />,
            <path d="M94 146Q160 196 226 146Q220 180 160 194Q100 180 94 146" />,
          ].map((v, i) =>
            v && i === a["Facial hair"] ? (
              <g key={i} fill={hair}>
                {v}
              </g>
            ) : null,
          )}
          {a.Face === 0 && a["Facial hair"] === 0 && (
            <path d="M141 157Q162 178 186 154" strokeWidth="3.5" fill="none" />
          )}
          </g>
          {a.Hair > 0 && (
            <path
              fill={hair}
              d={
                [
                  "",
                  "M89 102Q127 20 226 91L168 82L181 102L129 86Z",
                  "M85 106Q88 44 151 62Q197 33 235 105Q199 79 167 99Q123 78 85 106",
                  "M84 98L96 49L128 72L155 37L174 65L208 45L228 100Z",
                  "M83 157Q58 34 160 57Q262 34 237 157L215 93L161 82L105 93Z",
                  "M89 103Q65 66 109 71Q111 43 143 59Q166 30 188 63Q226 49 225 76Q260 79 230 103Q200 89 179 100Q152 80 128 100Z",
                ][a.Hair]
              }
            />
          )}
          {
            [
              <g>
                <path d="M102 60V91Q158 69 218 91V60" fill="#5121ae" />
                <path d="M65 60L160 24L255 60L160 88Z" fill={"url(#"+id+"cap)"} />
                <path
                  d="M160 54L232 64V95"
                  fill="none"
                  stroke={gold}
                  strokeWidth="5"
                />
                <path d="M232 88l-8 20h16Z" fill={gold} />
              </g>,
              null,
              <g fill={gold}>
                <path d="M88 83C90 9 230 9 232 83Z" />
                <rect x="79" y="77" width="162" height="14" rx="6" />
                <path d="M147 70V34H173V70" />
              </g>,
              <g fill="#9be968">
                <path
                  d="M74 124C66 9 254 9 246 124"
                  fill="none"
                  strokeWidth="12"
                />
                <rect x="61" y="99" width="30" height="55" rx="14" />
                <rect x="229" y="99" width="30" height="55" rx="14" />
                <path d="M73 151Q78 173 129 173" fill="none" strokeWidth="6" />
              </g>,
              <path
                d="M92 86C92 16 228 16 228 86Q272 106 184 96L136 84Z"
                fill="#fc6b54"
              />,
              <path
                d="M106 82L94 36L132 59L160 22L188 59L226 36L214 82Z"
                fill={gold}
              />,
            ][a.Hats]
          }
          </g>
        </g>
      </g>
    </svg>
  );
}
