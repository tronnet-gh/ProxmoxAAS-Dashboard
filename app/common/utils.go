package common

import (
	"bufio"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"reflect"
	"strconv"
	"strings"

	"github.com/tdewolff/minify/v2"

	paas "proxmoxaas-dashboard/proxmoxaas-common-lib"
)

// get config file from configPath
func GetConfig(configPath string) Config {
	root, err := os.OpenRoot(".")
	if err != nil {
		log.Fatal("[ERR ] error opening root dir: ", err)
	}
	defer root.Close()

	content, err := root.ReadFile(configPath)
	if err != nil {
		log.Fatal("[ERR ] error opening config file: ", err)
	}

	var config Config
	err = json.Unmarshal(content, &config)
	if err != nil {
		log.Fatal("[ERR ] error parsing config file: ", err)
	}

	return config
}

// initialize minifier using the meta types specified
func InitMinify() *minify.M {
	m := minify.New()
	for _, v := range MimeTypes {
		if v.Minifier != nil {
			m.AddFunc(v.Type, v.Minifier)
		}
	}
	return m
}

func MinifyStatic(m *minify.M, files embed.FS) map[string]StaticFile {
	minified := make(map[string]StaticFile)
	err := fs.WalkDir(files, ".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() {
			v, err := files.ReadFile(path)
			if err != nil {
				log.Fatalf("[ERR ] error parsing template file %s: %s", path, err.Error())
			}
			x := strings.Split(entry.Name(), ".")
			if len(x) >= 2 { // file has extension
				mimetype, ok := MimeTypes[x[len(x)-1]]
				if ok && mimetype.Minifier != nil { // if the extension is mapped in MimeTypes and has a minifier
					min, err := m.String(mimetype.Type, string(v)) // try to minify
					if err != nil {
						log.Fatalf("[ERR ] error minifying file %s: %s", path, err.Error())
					}
					minified[path] = StaticFile{
						Data:     min,
						MimeType: mimetype,
					}
				} else { // if extension is not in MimeTypes and does not have minifier, skip minify
					minified[path] = StaticFile{
						Data:     string(v),
						MimeType: mimetype,
					}
				}
			} else { // if the file has no extension, skip minify
				mimetype := MimeTypes["*"]
				minified[path] = StaticFile{
					Data:     string(v),
					MimeType: mimetype,
				}
			}
		}
		return nil
	})

	if err != nil {
		log.Printf("[ERR ] error in MinifyStatic: %s", err)
		return nil
	} else {
		return minified
	}
}

func LoadHTML(html map[string]StaticFile) *template.Template {
	funcMap := template.FuncMap{
		"MapKeys": func(x any, sep string) string {
			v := reflect.ValueOf(x)
			keys := v.MapKeys()
			var s strings.Builder
			for i := range keys {
				if i != 0 {
					s.WriteString(sep)
				}
				s.WriteString(keys[i].String())
			}
			return s.String()
		},
		"Map": func(values ...any) (map[string]any, error) {
			if len(values)%2 != 0 {
				return nil, errors.New("invalid dict call")
			}
			dict := make(map[string]any, len(values)/2)
			for i := 0; i < len(values); i += 2 {
				key, ok := values[i].(string)
				if !ok {
					return nil, errors.New("dict keys must be strings")
				}
				dict[key] = values[i+1]
			}
			return dict, nil
		},
		"ToString": func(item any) (string, error) {
			p, ok := item.(paas.Printable)
			if !ok {
				return "", fmt.Errorf("ToString: %T does not implement Printable", item)
			}
			return p.ToString(), nil
		},
		// templates do not convert []T to []any, so accept any slice and walk it with reflection
		"SliceToString": func(slice any, sep string) (string, error) {
			v := reflect.ValueOf(slice)
			if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
				return "", fmt.Errorf("SliceToString: expected a slice, got %T", slice)
			}
			var s strings.Builder
			for i := range v.Len() {
				p, ok := v.Index(i).Interface().(paas.Printable)
				if !ok {
					return "", fmt.Errorf("SliceToString: %s does not implement Printable", v.Index(i).Type())
				}
				if i != 0 {
					s.WriteString(sep)
				}
				s.WriteString(p.ToString())
			}
			return s.String(), nil
		},
		"MarshallJson": func(item any) (string, error) {
			x, err := json.Marshal(item)
			return string(x), err
		},
		"MarshallJsonPretty": func(item any) (string, error) {
			x, err := json.MarshalIndent(item, "", "\t")
			return string(x), err
		},
	}
	root := template.New("").Funcs(funcMap)
	if err := LoadAndAddToRoot(funcMap, root, html); err != nil {
		log.Fatal(err)
	}
	return root
}

func LoadAndAddToRoot(FuncMap template.FuncMap, root *template.Template, html map[string]StaticFile) error {
	for name, file := range html {
		t := root.New(name).Funcs(FuncMap)
		_, err := t.Parse(file.Data)
		if err != nil {
			return err
		}
	}
	return nil
}

func TemplateMinifier(m *minify.M, w io.Writer, r io.Reader, _ map[string]string) error {
	// remove newlines and tabs
	rb := bufio.NewReader(r)
	for {
		line, err := rb.ReadString('\n')
		if err != nil && err != io.EOF {
			return err
		}
		line = strings.Replace(line, "\n", "", -1)
		line = strings.Replace(line, "\t", "", -1)
		line = strings.Replace(line, "    ", "", -1)
		if _, errws := io.WriteString(w, line); errws != nil {
			return errws
		}
		if err == io.EOF {
			break
		}
	}
	return nil
}

func HandleNonFatalError(w http.ResponseWriter, err error) {
	log.Printf("[WARN] encountered a non-fatal server error: %s", err.Error())
	w.WriteHeader(http.StatusInternalServerError)
}

func RequestGetAPI(path string, auth *paas.Auth, body any) (*http.Response, int, error) {
	req, err := http.NewRequest("GET", Global.API+path, nil)
	if err != nil {
		return nil, 0, err
	}

	if auth != nil {
		for k, v := range GetRequestContextFromCookies(*auth) {
			req.AddCookie(&http.Cookie{Name: k, Value: v, Secure: true})
		}
	}

	client := &http.Client{}
	response, err := client.Do(req)
	if err != nil {
		return nil, response.StatusCode, err
	} else if response.StatusCode != 200 {
		return response, response.StatusCode, nil
	}

	data, err := io.ReadAll(response.Body)
	if err != nil {
		return nil, response.StatusCode, err
	}

	err = response.Body.Close()
	if err != nil {
		return nil, response.StatusCode, err
	}
	switch body.(type) { // write json to body object depending on type, currently supports map[string]any (ie json) or []any (ie array of json)
	case *map[string]any:
		err = json.Unmarshal(data, &body)
		if err != nil {
			return nil, response.StatusCode, err
		}
	case *[]any:
		err = json.Unmarshal(data, &body)
		if err != nil {
			return nil, response.StatusCode, err
		}
	default:
	}

	return response, response.StatusCode, nil
}

func GetAuthFromRequest(r *http.Request) (paas.Auth, error) {
	_, errAuth := r.Cookie("auth")
	username, errUsername := r.Cookie("username")
	token, errToken := r.Cookie("PVEAuthCookie")
	csrf, errCSRF := r.Cookie("CSRFPreventionToken")
	access, errAccess := r.Cookie("PAASAccessManagerTicket")

	if errUsername != nil || errAuth != nil || errToken != nil ||
		errCSRF != nil || errAccess != nil {
		return paas.Auth{}, fmt.Errorf(
			"error occurred getting user cookies: (auth: %v, token: %v, csrf: %v)",
			errAuth, errToken, errCSRF,
		)
	}

	return paas.Auth{
		Username:            username.Value,
		Token:               token.Value,
		CSRF:                csrf.Value,
		AccessManagerTicket: access.Value,
	}, nil
}

func GetInstancePathFromRequest(r *http.Request) (paas.InstancePath, error) {
	query := r.URL.Query()

	req_node := query.Get("node")
	req_type := query.Get("type")
	req_vmid := query.Get("vmid")

	if req_node == "" || req_type == "" || req_vmid == "" {
		return paas.InstancePath{}, fmt.Errorf(
			"request missing required values: (node: %s, type: %s, vmid: %s)",
			req_node, req_type, req_vmid,
		)
	}

	vmid_int, err := strconv.ParseUint(req_vmid, 10, 64)
	if err != nil {
		return paas.InstancePath{}, err
	}

	vm_path := paas.InstancePath{
		NodeName:     req_node,
		InstanceType: paas.InstanceType(req_type),
		InstanceID:   paas.InstanceID(vmid_int),
	}

	return vm_path, nil
}

func GetRequestContextFromCookies(auth paas.Auth) map[string]string {
	return map[string]string{
		"username":                auth.Username,
		"PVEAuthCookie":           auth.Token,
		"CSRFPreventionToken":     auth.CSRF,
		"PAASAccessManagerTicket": auth.AccessManagerTicket,
	}
}
