package g0mux

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"sync"
	"testing"
	"time"
)

type shortWriter struct {
	max int
	buf strings.Builder
}

func (w *shortWriter) Write(p []byte) (int, error) {
	if len(p) > w.max {
		p = p[:w.max]
	}
	return w.buf.WriteString(string(p))
}

func TestWriteFullHandlesShortWrites(t *testing.T) {
	w := &shortWriter{max: 3}
	if err := writeFull(w, []byte("abcdefgh")); err != nil {
		t.Fatalf("writeFull: %v", err)
	}
	if got := w.buf.String(); got != "abcdefgh" {
		t.Fatalf("written bytes = %q, want %q", got, "abcdefgh")
	}
}

func TestWriteFullRejectsZeroProgress(t *testing.T) {
	w := zeroWriter{}
	if err := writeFull(w, []byte("x")); !errors.Is(err, io.ErrShortWrite) {
		t.Fatalf("writeFull error = %v, want io.ErrShortWrite", err)
	}
}

type zeroWriter struct{}

func (zeroWriter) Write([]byte) (int, error) { return 0, nil }

type testPeer struct {
	conn net.Conn
	mu   sync.Mutex
	scan *bufio.Scanner
}

func newPipeSession(t *testing.T) (*Session, *testPeer) {
	t.Helper()
	client, server := net.Pipe()
	peer := &testPeer{conn: server, scan: bufio.NewScanner(server)}
	peer.scan.Buffer(make([]byte, 1024), 4*1024*1024)
	s := NewSession(client)
	t.Cleanup(func() {
		_ = s.Close()
		_ = peer.conn.Close()
	})
	return s, peer
}

func (p *testPeer) read(t *testing.T) map[string]json.RawMessage {
	t.Helper()
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.scan.Scan() {
		t.Fatalf("peer read failed: %v", p.scan.Err())
	}
	var msg map[string]json.RawMessage
	if err := json.Unmarshal(p.scan.Bytes(), &msg); err != nil {
		t.Fatalf("decode client frame: %v", err)
	}
	return msg
}

func (p *testPeer) send(t *testing.T, v any) {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	raw = append(raw, '\n')
	if _, err := p.conn.Write(raw); err != nil {
		t.Fatalf("peer write: %v", err)
	}
}

func stringField(t *testing.T, raw json.RawMessage, key string) string {
	t.Helper()
	var msg map[string]json.RawMessage
	if err := json.Unmarshal(raw, &msg); err != nil {
		t.Fatal(err)
	}
	var value string
	_ = json.Unmarshal(msg[key], &value)
	return value
}

func TestUnknownResponseFailsSession(t *testing.T) {
	s, peer := newPipeSession(t)
	peer.send(t, map[string]any{"jsonrpc": "2.0", "id": "not-registered", "result": map[string]any{}})
	select {
	case <-s.closed:
		if !strings.Contains(s.sessionErr().Error(), "unknown wire id") {
			t.Fatalf("unexpected session error: %v", s.sessionErr())
		}
	case <-time.After(time.Second):
		t.Fatal("unknown response did not fail the session")
	}
}

func TestMalformedFrameFailsSession(t *testing.T) {
	s, peer := newPipeSession(t)
	if _, err := peer.conn.Write([]byte("{not-json}\n")); err != nil {
		t.Fatal(err)
	}
	select {
	case <-s.closed:
		if !strings.Contains(s.sessionErr().Error(), "invalid JSON-RPC frame") {
			t.Fatalf("unexpected session error: %v", s.sessionErr())
		}
	case <-time.After(time.Second):
		t.Fatal("malformed frame did not fail the session")
	}
}

func TestCloseReleasesPendingCall(t *testing.T) {
	s, peer := newPipeSession(t)
	done := make(chan error, 1)
	go func() {
		_, err := s.Call(context.Background(), json.RawMessage([]byte("\"external-1\"")), "tools/list", map[string]any{})
		done <- err
	}()
	request := peer.read(t)
	if got := stringField(t, mustJSON(t, request), "method"); got != "tools/list" {
		t.Fatalf("request method = %q", got)
	}
	if err := s.Close(); err != nil {
		t.Fatalf("close session: %v", err)
	}
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("pending call returned nil error after close")
		}
	case <-time.After(time.Second):
		t.Fatal("pending call was not released by close")
	}
}

func mustJSON(t *testing.T, value any) json.RawMessage {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestSubscriptionOverflowRetiresWireRequest(t *testing.T) {
	s, peer := newPipeSession(t)
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	opened := make(chan *Subscription, 1)
	openErr := make(chan error, 1)
	go func() {
		sub, err := s.OpenSubscription(ctx, json.RawMessage([]byte("\"caller-sub\"")), map[string]any{"toolsListChanged": true})
		if err != nil {
			openErr <- err
			return
		}
		opened <- sub
	}()
	request := peer.read(t)
	var wireID string
	_ = json.Unmarshal(request["id"], &wireID)
	peer.send(t, map[string]any{
		"jsonrpc": "2.0", "method": "notifications/subscriptions/acknowledged",
		"params": map[string]any{"_meta": map[string]any{"io.modelcontextprotocol/subscriptionId": wireID}},
	})
	var sub *Subscription
	select {
	case sub = <-opened:
	case err := <-openErr:
		t.Fatalf("open subscription: %v", err)
	case <-ctx.Done():
		t.Fatal("subscription acknowledgement timed out")
	}

	for i := 0; i < cap(sub.Events)+1; i++ {
		peer.send(t, map[string]any{
			"jsonrpc": "2.0", "method": "notifications/tools/list_changed",
			"params": map[string]any{"_meta": map[string]any{"io.modelcontextprotocol/subscriptionId": wireID}, "sequence": i},
		})
	}
	select {
	case <-sub.done:
	case <-time.After(time.Second):
		t.Fatal("overflow did not terminate subscription")
	}
	if !errors.Is(sub.Err(), ErrSubscriptionOverflow) {
		t.Fatalf("subscription error = %v, want overflow", sub.Err())
	}

	peer.send(t, map[string]any{"jsonrpc": "2.0", "id": wireID, "result": map[string]any{}})
	select {
	case <-s.closed:
		t.Fatalf("late terminal response after overflow killed session: %v", s.sessionErr())
	case <-time.After(30 * time.Millisecond):
	}
}

func TestRetiredWireIDsAreBounded(t *testing.T) {
	s, peer := newPipeSession(t)
	_ = peer
	for i := 0; i < maxRetiredWireIDs+200; i++ {
		s.retire(wireKey(fmt.Sprintf("retired-%d", i)))
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if got := len(s.retired); got > maxRetiredWireIDs {
		t.Fatalf("retired ID count = %d, max = %d", got, maxRetiredWireIDs)
	}
	if _, ok := s.retired[wireKey("retired-0")]; ok {
		t.Fatal("oldest tombstone should have been evicted")
	}
	if _, ok := s.retired[wireKey(fmt.Sprintf("retired-%d", maxRetiredWireIDs+199))]; !ok {
		t.Fatal("newest tombstone was not retained")
	}
}

type writeFailConn struct {
	closed chan struct{}
	once   sync.Once
}

func newWriteFailConn() *writeFailConn {
	return &writeFailConn{closed: make(chan struct{})}
}

func (c *writeFailConn) Read([]byte) (int, error) {
	<-c.closed
	return 0, io.EOF
}

func (c *writeFailConn) Write([]byte) (int, error) {
	return 0, errors.New("injected write failure")
}

func (c *writeFailConn) Close() error {
	c.once.Do(func() { close(c.closed) })
	return nil
}

func TestWriteFailureClosesSessionAndReleasesCall(t *testing.T) {
	conn := newWriteFailConn()
	s := NewSession(conn)
	_, err := s.Call(context.Background(), json.RawMessage([]byte("17")), "tools/list", map[string]any{})
	if err == nil || !strings.Contains(err.Error(), "injected write failure") {
		t.Fatalf("Call error = %v, want injected write failure", err)
	}
	select {
	case <-s.closed:
	case <-time.After(time.Second):
		t.Fatal("write failure did not close session")
	}
	select {
	case <-conn.closed:
	default:
		t.Fatal("write failure did not close underlying connection")
	}
}

func TestOpenSubscriptionTimeoutIgnoresLateAcknowledgement(t *testing.T) {
	s, peer := newPipeSession(t)
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Millisecond)
	defer cancel()

	result := make(chan error, 1)
	go func() {
		_, err := s.OpenSubscription(ctx, json.RawMessage([]byte("\"late-ack-caller\"")), map[string]any{"toolsListChanged": true})
		result <- err
	}()
	request := peer.read(t)
	var wireID string
	_ = json.Unmarshal(request["id"], &wireID)

	if err := <-result; !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("OpenSubscription error = %v, want deadline exceeded", err)
	}

	peer.send(t, map[string]any{
		"jsonrpc": "2.0", "method": "notifications/subscriptions/acknowledged",
		"params": map[string]any{"_meta": map[string]any{"io.modelcontextprotocol/subscriptionId": wireID}},
	})
	select {
	case <-s.closed:
		t.Fatalf("late acknowledgement closed session: %v", s.sessionErr())
	case <-time.After(25 * time.Millisecond):
	}

	callDone := make(chan error, 1)
	go func() {
		_, err := s.Call(context.Background(), json.RawMessage([]byte("18")), "tools/list", map[string]any{})
		callDone <- err
	}()
	next := peer.read(t)
	var nextID string
	_ = json.Unmarshal(next["id"], &nextID)
	peer.send(t, map[string]any{"jsonrpc": "2.0", "id": nextID, "result": map[string]any{"tools": []any{}}})
	select {
	case err := <-callDone:
		if err != nil {
			t.Fatalf("call after late acknowledgement: %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("call after late acknowledgement did not complete")
	}
}

func TestCallerIDJSONTypeIsPreserved(t *testing.T) {
	s, peer := newPipeSession(t)
	done := make(chan json.RawMessage, 1)
	errs := make(chan error, 1)
	go func() {
		raw, err := s.Call(context.Background(), json.RawMessage([]byte("42")), "tools/list", map[string]any{})
		if err != nil {
			errs <- err
			return
		}
		done <- raw
	}()
	request := peer.read(t)
	var wireID string
	_ = json.Unmarshal(request["id"], &wireID)
	peer.send(t, map[string]any{"jsonrpc": "2.0", "id": wireID, "result": map[string]any{"tools": []any{}}})
	select {
	case err := <-errs:
		t.Fatal(err)
	case raw := <-done:
		var response map[string]json.RawMessage
		if err := json.Unmarshal(raw, &response); err != nil {
			t.Fatal(err)
		}
		if got := string(response["id"]); got != "42" {
			t.Fatalf("restored caller ID = %s, want numeric JSON ID 42", got)
		}
	case <-time.After(time.Second):
		t.Fatal("call did not complete")
	}
}
