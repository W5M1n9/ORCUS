// Command orcus-miniprogram-surface extracts a deterministic static surface
// from an unencrypted WeChat Mini Program package for ORCUS workers.
package main

import (
	"flag"
	"fmt"
	"os"

	"github.com/Autumn-27/orcus/internal/clihelp"
	"github.com/Autumn-27/orcus/miniprogram"
)

func main() {
	out := flag.String("o", "", clihelp.T("write the JSON document to this file instead of stdout", "tulis dokumen JSON ke berkas ini, bukan ke stdout"))
	appID := flag.String("app-id", "", clihelp.T("attach the WeChat AppID for task-scope ingestion", "lampirkan WeChat AppID untuk impor cakupan tugas"))
	pretty := flag.Bool("pretty", true, clihelp.T("indent the JSON output", "beri indentasi pada output JSON"))
	flag.Usage = func() {
		fmt.Fprintf(os.Stderr, clihelp.T("usage: %s [-app-id wx<16 hex>] [-o out.json] [-pretty=false] <app.wxapkg>\n", "penggunaan: %s [-app-id wx<16 hex>] [-o out.json] [-pretty=false] <app.wxapkg>\n"), os.Args[0])
	}
	flag.Parse()
	if flag.NArg() != 1 {
		flag.Usage()
		os.Exit(2)
	}
	surface, err := miniprogram.ParseWithAppID(flag.Arg(0), *appID)
	if err != nil {
		fmt.Fprintln(os.Stderr, "orcus-miniprogram-surface:", err)
		os.Exit(1)
	}
	var output *os.File
	if *out == "" {
		output = os.Stdout
	} else {
		output, err = os.OpenFile(*out, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
		if err != nil {
			fmt.Fprintln(os.Stderr, "orcus-miniprogram-surface: open output:", err)
			os.Exit(1)
		}
		defer output.Close()
	}
	if err := miniprogram.WriteJSON(output, surface, *pretty); err != nil {
		fmt.Fprintln(os.Stderr, "orcus-miniprogram-surface: write:", err)
		os.Exit(1)
	}
}
