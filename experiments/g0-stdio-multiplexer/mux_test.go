package g0mux

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strconv"
	"sync"
	"testing"
	"time"
)

type pipeConn struct {
	r io.ReadCloser
	w io.WriteCloser
}

func (p *pipeConn) Read(b []byte) (int, error)  { return p.r.Read(b) }
func (p *pipeConn) Write(b []byte) (int, error) { return p.w.Write(b) }
func (p *pipeConn) Close() error {
	_ = p.w.Close()
	return p.r.Close()
}

func TestG0ChildProcess(t *testing.T) {
	if os.Getenv("G0_FIXTURE_CHILD") != "1" {
		return
	}
	runFixture()
	os.Exit(0)
}

func startChild(t *testing.T) (*Session, *exec.Cmd) {
	t.Helper()
	cmd := exec.Command(os.Args[0], "-test.run=^TestG0ChildProcess$")
	cmd.Env = append(os.Environ(), "G0_FIXTURE_CHILD=1")
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	s := NewSession(&pipeConn{r: stdout, w: stdin})
	t.Cleanup(func() {
		_ = s.Close()
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
	})
	return s, cmd
}

func runFixture() {
	scanner := bufio.NewScanner(os.Stdin)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
	var writeMu sync.Mutex
	var subsMu sync.Mutex
	subs := make(map[string]bool)
	write := func(v any) {
		raw, err := json.Marshal(v)
		if err != nil {
			return
		}
		writeMu.Lock()
		_, _ = os.Stdout.Write(append(raw, '\n'))
		writeMu.Unlock()
	}
	for scanner.Scan() {
		var msg map[string]json.RawMessage
		if json.Unmarshal(scanner.Bytes(), &msg) != nil {
			continue
		}
		var method string
		_ = json.Unmarshal(msg["method"], &method)
		var id string
		_ = json.Unmarshal(msg["id"], &id)
		var params map[string]json.RawMessage
		_ = json.Unmarshal(msg["params"], &params)

		switch method {
		case "subscriptions/listen":
			subsMu.Lock()
			subs[id] = true
			subsMu.Unlock()
			write(map[string]any{
				"jsonrpc": "2.0", "method": "notifications/subscriptions/acknowledged",
				"params": map[string]any{
					"notifications": map[string]any{"toolsListChanged": true},
					"_meta":         map[string]any{"io.modelcontextprotocol/subscriptionId": id},
				},
			})
		case "notifications/cancelled":
			var requestID string
			_ = json.Unmarshal(params["requestId"], &requestID)
			subsMu.Lock()
			delete(subs, requestID)
			subsMu.Unlock()
			write(map[string]any{"jsonrpc": "2.0", "id": requestID, "result": map[string]any{}})
		case "tools/list":
			write(map[string]any{
				"jsonrpc": "2.0", "id": id,
				"result": map[string]any{"tools": []any{map[string]any{"name": "alpha", "description": "fixture tool"}}},
			})
		case "tools/call":
			var name string
			_ = json.Unmarshal(params["name"], &name)
			var delay int
			_ = json.Unmarshal(params["delayMs"], &delay)
			var echo string
			_ = json.Unmarshal(params["echo"], &echo)
			go func(requestID, toolName, value string, delayMs int) {
				if toolName == "hold" {
					return
				}
				boundedDelay(delayMs)
				if toolName == "emit-change" {
					subsMu.Lock()
					ids := make([]string, 0, len(subs))
					for subID := range subs {
						ids = append(ids, subID)
					}
					subsMu.Unlock()
					for _, subID := range ids {
						write(map[string]any{
							"jsonrpc": "2.0", "method": "notifications/tools/list_changed",
							"params": map[string]any{"_meta": map[string]any{"io.modelcontextprotocol/subscriptionId": subID}},
						})
					}
				}
				write(map[string]any{
					"jsonrpc": "2.0", "id": requestID,
					"result": map[string]any{"echo": value, "tool": toolName},
				})
			}(id, name, echo, delay)
		case "initialize":
			write(map[string]any{"jsonrpc": "2.0", "id": id, "result": map[string]any{"protocolVersion": "2026-07-28"}})
		default:
			write(map[string]any{"jsonrpc": "2.0", "id": id, "error": map[string]any{"code": -32601, "message": "method not found"}})
		}
	}
}

func callerID(n int) json.RawMessage {
	return json.RawMessage(strconv.Quote(fmt.Sprintf("caller-%d", n)))
}

func responseID(t *testing.T, raw json.RawMessage) string {
	t.Helper()
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatal(err)
	}
	var id string
	_ = json.Unmarshal(m["id"], &id)
	return id
}

func TestConcurrentCallsAndLongLivedSubscription(t *testing.T) {
	s, _ := startChild(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	sub, err := s.OpenSubscription(ctx, callerID(900), map[string]any{"toolsListChanged": true})
	if err != nil {
		t.Fatalf("open subscription: %v", err)
	}

	const count = 16
	type result struct {
		id  string
		err error
	}
	results := make(chan result, count+1)
	for i := 0; i < count; i++ {
		i := i
		go func() {
			raw, err := s.Call(ctx, callerID(i), "tools/call", map[string]any{
				"name": "echo", "echo": fmt.Sprintf("value-%d", i), "delayMs": (count - i) * 7,
			})
			if err != nil {
				results <- result{err: err}
				return
			}
			results <- result{id: responseID(t, raw)}
		}()
	}
	go func() {
		raw, err := s.Call(ctx, callerID(1000), "tools/list", map[string]any{})
		if err != nil {
			results <- result{err: err}
			return
		}
		results <- result{id: responseID(t, raw)}
	}()

	seen := make(map[string]bool)
	for i := 0; i < count+1; i++ {
		r := <-results
		if r.err != nil {
			t.Fatal(r.err)
		}
		if seen[r.id] {
			t.Fatalf("duplicate/misrouted caller response id %q", r.id)
		}
		seen[r.id] = true
	}
	for i := 0; i < count; i++ {
		if !seen[fmt.Sprintf("caller-%d", i)] {
			t.Fatalf("missing response for caller-%d", i)
		}
	}
	if !seen["caller-1000"] {
		t.Fatal("missing tools/list response while subscription remained active")
	}

	_, err = s.Call(ctx, callerID(1001), "tools/call", map[string]any{"name": "emit-change"})
	if err != nil {
		t.Fatalf("emit change: %v", err)
	}
	select {
	case event := <-sub.Events:
		var msg map[string]json.RawMessage
		_ = json.Unmarshal(event.Raw, &msg)
		var method string
		_ = json.Unmarshal(msg["method"], &method)
		if method != "notifications/tools/list_changed" {
			t.Fatalf("unexpected subscription event method %q", method)
		}
	case <-ctx.Done():
		t.Fatal("timed out waiting for tools/list_changed")
	}

	cancelCtx, cancelSub := context.WithTimeout(context.Background(), time.Second)
	defer cancelSub()
	if err := s.CancelSubscription(cancelCtx, sub); err != nil {
		t.Fatalf("cancel subscription: %v", err)
	}
}

func TestOutOfOrderResponsesAndLateResponseTombstone(t *testing.T) {
	s, _ := startChild(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	type result struct {
		expected string
		actual   string
		err      error
	}
	results := make(chan result, 10)
	for i := 0; i < 10; i++ {
		i := i
		go func() {
			expected := fmt.Sprintf("caller-%d", i)
			raw, err := s.Call(ctx, callerID(i), "tools/call", map[string]any{
				"name": "echo", "echo": expected, "delayMs": (10 - i) * 10,
			})
			if err != nil {
				results <- result{expected: expected, err: err}
				return
			}
			results <- result{expected: expected, actual: responseID(t, raw)}
		}()
	}
	for i := 0; i < 10; i++ {
		r := <-results
		if r.err != nil {
			t.Fatal(r.err)
		}
		if r.actual != r.expected {
			t.Fatalf("response ID misrouted: expected %s, got %s", r.expected, r.actual)
		}
	}

	short, stop := context.WithTimeout(context.Background(), 15*time.Millisecond)
	defer stop()
	_, err := s.Call(short, callerID(77), "tools/call", map[string]any{
		"name": "late", "echo": "late-response", "delayMs": 150,
	})
	if err == nil {
		t.Fatal("expected request timeout")
	}
	raw, err := s.Call(ctx, callerID(78), "tools/list", map[string]any{})
	if err != nil {
		t.Fatalf("request after retired late response: %v", err)
	}
	if got := responseID(t, raw); got != "caller-78" {
		t.Fatalf("late response corrupted subsequent routing: got %q", got)
	}
}

func TestChildExitFailsPendingRequest(t *testing.T) {
	s, cmd := startChild(t)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := s.Call(ctx, callerID(500), "tools/call", map[string]any{
			"name": "hold", "echo": "never",
		})
		done <- err
	}()
	time.Sleep(50 * time.Millisecond)
	if err := cmd.Process.Kill(); err != nil {
		t.Fatalf("kill fixture child: %v", err)
	}
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("pending request unexpectedly succeeded after child exit")
		}
	case <-time.After(time.Second):
		t.Fatal("pending request was not released after child exit")
	}
}

func TestMultipleSubscriptionsAreDemultiplexedIndependently(t *testing.T) {
	s, _ := startChild(t)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	first, err := s.OpenSubscription(ctx, callerID(901), map[string]any{"toolsListChanged": true})
	if err != nil {
		t.Fatalf("open first subscription: %v", err)
	}
	second, err := s.OpenSubscription(ctx, callerID(902), map[string]any{"toolsListChanged": true})
	if err != nil {
		t.Fatalf("open second subscription: %v", err)
	}
	if first.ID == second.ID {
		t.Fatal("subscription IDs must be unique")
	}

	_, err = s.Call(ctx, callerID(903), "tools/call", map[string]any{"name": "emit-change"})
	if err != nil {
		t.Fatalf("emit change: %v", err)
	}

	readSubscriptionID := func(sub *Subscription) string {
		select {
		case event := <-sub.Events:
			var msg map[string]json.RawMessage
			if err := json.Unmarshal(event.Raw, &msg); err != nil {
				t.Fatal(err)
			}
			var params map[string]json.RawMessage
			_ = json.Unmarshal(msg["params"], &params)
			var meta map[string]json.RawMessage
			_ = json.Unmarshal(params["_meta"], &meta)
			var got string
			_ = json.Unmarshal(meta["io.modelcontextprotocol/subscriptionId"], &got)
			return got
		case <-ctx.Done():
			t.Fatal("timed out waiting for subscription event")
			return ""
		}
	}
	if got := readSubscriptionID(first); got != first.ID {
		t.Fatalf("first subscription received event for %q, want %q", got, first.ID)
	}
	if got := readSubscriptionID(second); got != second.ID {
		t.Fatalf("second subscription received event for %q, want %q", got, second.ID)
	}

	cancelCtx, cancelOne := context.WithTimeout(context.Background(), time.Second)
	defer cancelOne()
	if err := s.CancelSubscription(cancelCtx, first); err != nil {
		t.Fatalf("cancel first subscription: %v", err)
	}
	_, err = s.Call(ctx, callerID(904), "tools/call", map[string]any{"name": "emit-change"})
	if err != nil {
		t.Fatalf("emit change after first cancellation: %v", err)
	}
	if got := readSubscriptionID(second); got != second.ID {
		t.Fatalf("remaining subscription received event for %q, want %q", got, second.ID)
	}
	select {
	case <-first.Events:
		t.Fatal("cancelled subscription unexpectedly received a further event")
	default:
	}
	if err := s.CancelSubscription(cancelCtx, second); err != nil {
		t.Fatalf("cancel second subscription: %v", err)
	}
}
