package g0mux

import (
	"context"
	"encoding/json"
	"io"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func startNodeSDKChild(t *testing.T) (*Session, *exec.Cmd) {
	t.Helper()
	_, sourceFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("runtime.Caller did not return source path")
	}
	fixture := filepath.Join(filepath.Dir(sourceFile), "fixtures", "stdio-sdk-server.mjs")
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skipf("Node.js is not available on PATH: %v", err)
	}
	cmd := exec.Command(node, fixture)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	cmd.Stderr = io.Discard
	if err := cmd.Start(); err != nil {
		t.Fatalf("start TypeScript SDK stdio fixture: %v", err)
	}
	session := NewSession(&pipeConn{r: stdout, w: stdin})
	t.Cleanup(func() {
		_ = session.Close()
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
	})
	return session, cmd
}

func decodeRPCResponse(t *testing.T, raw json.RawMessage) map[string]json.RawMessage {
	t.Helper()
	var response map[string]json.RawMessage
	if err := json.Unmarshal(raw, &response); err != nil {
		t.Fatalf("decode JSON-RPC response: %v", err)
	}
	if rpcErr, exists := response["error"]; exists {
		t.Fatalf("JSON-RPC returned error: %s", string(rpcErr))
	}
	return response
}

func callResult(t *testing.T, response map[string]json.RawMessage) map[string]json.RawMessage {
	t.Helper()
	var result map[string]json.RawMessage
	if err := json.Unmarshal(response["result"], &result); err != nil {
		t.Fatalf("decode result: %v", err)
	}
	return result
}

func sdkToolNames(t *testing.T, result map[string]json.RawMessage) map[string]bool {
	t.Helper()
	var tools []map[string]json.RawMessage
	if err := json.Unmarshal(result["tools"], &tools); err != nil {
		t.Fatalf("decode tools/list result: %v", err)
	}
	names := make(map[string]bool, len(tools))
	for _, tool := range tools {
		var name string
		_ = json.Unmarshal(tool["name"], &name)
		names[name] = true
	}
	return names
}

func sdkToolText(t *testing.T, result map[string]json.RawMessage) string {
	t.Helper()
	var content []map[string]json.RawMessage
	if err := json.Unmarshal(result["content"], &content); err != nil {
		t.Fatalf("decode tools/call content: %v", err)
	}
	for _, item := range content {
		var kind, value string
		_ = json.Unmarshal(item["type"], &kind)
		_ = json.Unmarshal(item["text"], &value)
		if kind == "text" {
			return value
		}
	}
	t.Fatalf("tools/call response has no text content: %s", string(mustJSON(t, result)))
	return ""
}

func TestG2TypeScriptSDKStdioChildLifecycleAndToolListChanged(t *testing.T) {
	session, _ := startNodeSDKChild(t)
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()

	initializeRaw, err := session.Call(ctx, callerID(2001), "initialize", map[string]any{
		"protocolVersion": "2026-07-28",
		"capabilities":    map[string]any{},
		"clientInfo":      map[string]any{"name": "rcommander-g2-go-multiplexer", "version": "0.1.0"},
	})
	if err != nil {
		t.Fatalf("initialize SDK child: %v", err)
	}
	initialize := callResult(t, decodeRPCResponse(t, initializeRaw))
	var negotiated string
	_ = json.Unmarshal(initialize["protocolVersion"], &negotiated)
	if negotiated == "" {
		t.Fatalf("initialize response omitted protocolVersion: %s", string(initializeRaw))
	}
	if err := session.Notify(ctx, "notifications/initialized", map[string]any{}); err != nil {
		t.Fatalf("send initialized notification: %v", err)
	}

	// Probe the installed SDK's stdio listen support without assuming that
	// subscriptions/listen is available on this transport.
	listenCtx, cancelListen := context.WithTimeout(ctx, 700*time.Millisecond)
	acceptedSubscription, listenErr := session.OpenSubscription(listenCtx, callerID(2099), map[string]any{"toolsListChanged": true})
	cancelListen()
	if listenErr != nil {
		t.Logf("SDK stdio subscriptions/listen was not acknowledged: %v", listenErr)
	} else {
		t.Log("SDK stdio subscriptions/listen acknowledged")
	}

	listRaw, err := session.Call(ctx, callerID(2002), "tools/list", map[string]any{})
	if err != nil {
		t.Fatalf("initial tools/list: %v", err)
	}
	initialNames := sdkToolNames(t, callResult(t, decodeRPCResponse(t, listRaw)))
	if !initialNames["echo"] || !initialNames["add_dynamic_tool"] {
		t.Fatalf("initial SDK tool catalog incomplete: %#v", initialNames)
	}

	echoRaw, err := session.Call(ctx, callerID(2003), "tools/call", map[string]any{
		"name": "echo", "arguments": map[string]any{"text": "G2_STDIO_OK"},
	})
	if err != nil {
		t.Fatalf("tools/call echo: %v", err)
	}
	if got := sdkToolText(t, callResult(t, decodeRPCResponse(t, echoRaw))); got != "G2_STDIO_OK" {
		t.Fatalf("echo result = %q", got)
	}

	addRaw, err := session.Call(ctx, callerID(2005), "tools/call", map[string]any{
		"name": "add_dynamic_tool", "arguments": map[string]any{},
	})
	if err != nil {
		t.Fatalf("tools/call add_dynamic_tool: %v", err)
	}
	if got := sdkToolText(t, callResult(t, decodeRPCResponse(t, addRaw))); got != "DYNAMIC_TOOL_ADDED" {
		t.Fatalf("dynamic registration result = %q", got)
	}

	notificationEvents := session.Events
	if acceptedSubscription != nil {
		notificationEvents = acceptedSubscription.Events
	}
	select {
	case event := <-notificationEvents:
		var notification map[string]json.RawMessage
		if err := json.Unmarshal(event.Raw, &notification); err != nil {
			t.Fatal(err)
		}
		var method string
		_ = json.Unmarshal(notification["method"], &method)
		if method != "notifications/tools/list_changed" {
			t.Fatalf("SDK notification method = %q", method)
		}
	case <-ctx.Done():
		t.Fatal("timed out waiting for TypeScript SDK stdio tools/list_changed notification")
	}

	updatedRaw, err := session.Call(ctx, callerID(2006), "tools/list", map[string]any{})
	if err != nil {
		t.Fatalf("updated tools/list: %v", err)
	}
	updatedNames := sdkToolNames(t, callResult(t, decodeRPCResponse(t, updatedRaw)))
	if !updatedNames["dynamic_beta"] {
		t.Fatalf("updated catalog omitted dynamic_beta: %#v", updatedNames)
	}

	dynamicRaw, err := session.Call(ctx, callerID(2007), "tools/call", map[string]any{
		"name": "dynamic_beta", "arguments": map[string]any{},
	})
	if err != nil {
		t.Fatalf("tools/call dynamic_beta: %v", err)
	}
	if got := sdkToolText(t, callResult(t, decodeRPCResponse(t, dynamicRaw))); got != "DYNAMIC_BETA_OK" {
		t.Fatalf("dynamic tool result = %q", got)
	}

	if acceptedSubscription != nil {
		cancelCtx, cancelSubscription := context.WithTimeout(context.Background(), time.Second)
		defer cancelSubscription()
		if err := session.CancelSubscription(cancelCtx, acceptedSubscription); err != nil {
			t.Fatalf("cancel SDK subscription: %v", err)
		}
	}
}
