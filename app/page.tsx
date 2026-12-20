import { useEffect } from "react";
import { EmbedOutlet, LudicordActivity } from "ludicord";
import "./globals.css";
import "./player.css";
import "./streaming.css";

export default function Pages() {
  useEffect(() => {
    document.documentElement.lang = "en";
    document.title = "Lavatify · Listening room";
  }, []);

  return (
    <LudicordActivity defaultEmbed="home">
      <EmbedOutlet />
    </LudicordActivity>
  );
}
