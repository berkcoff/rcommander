package g0mux

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
	"sync/atomic"
	"time"
)

const maxRetiredWireIDs = 1024

var ErrSessionClosed = errors.New("stdio session closed")
var ErrSubscriptionOverflow = errors.New("subscription event queue overflow")
var ErrNotificationOverflow = errors.New("session notification queue overflow")

type wireConn interface {
	io.Reader
	io.Writer
	io.Closer
}

type pendingRequest struct {
	callerID json.RawMessage
	response chan json.RawMessage
	sub      *Subscription
}

type Event struct {
	Raw json.RawMessage
}

type Subscription struct {
	ID     string
	Events chan Event
	ack    chan error
	done   chan struct{}
	once   sync.Once
	mu     sync.Mutex
	err    error
}

func newSubscription(id string) *Subscription {
	return &Subscription{
		ID: id, Events: make(chan Event, 32),
		ack: make(chan error, 1), done: make(chan struct{}),
	}
}

func (s *Subscription) finish(err error) {
	s.once.Do(func() {
		s.mu.Lock()
		s.err = err
		s.mu.Unlock()
		close(s.done)
	})
}

func (s *Subscription) Err() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.err
}

type Session struct {
	conn   wireConn
	Events chan Event

	writeMu      sync.Mutex
	mu           sync.Mutex
	nextID       atomic.Uint64
	pending      map[string]*pendingRequest
	subs         map[string]*Subscription
	retired      map[string]struct{}
	retiredOrder []string

	closed    chan struct{}
	closeOnce sync.Once
	err       error
}

func NewSession(conn wireConn) *Session {
	s := &Session{
		conn: conn, Events: make(chan Event, 64), pending: make(map[string]*pendingRequest),
		subs: make(map[string]*Subscription), retired: make(map[string]struct{}),
		closed: make(chan struct{}),
	}
	go s.readLoop()
	return s
}

func (s *Session) nextWireID() string {
	return fmt.Sprintf("g0-%d", s.nextID.Add(1))
}

func wireKey(id string) string {
	b, _ := json.Marshal(id)
	return string(b)
}

func (s *Session) Call(ctx context.Context, callerID json.RawMessage, method string, params any) (json.RawMessage, error) {
	wireID := s.nextWireID()
	p := &pendingRequest{callerID: append(json.RawMessage(nil), callerID...), response: make(chan json.RawMessage, 1)}
	if err := s.register(wireKey(wireID), p, nil); err != nil {
		return nil, err
	}
	if err := s.writeMessage(map[string]any{"jsonrpc": "2.0", "id": wireID, "method": method, "params": params}); err != nil {
		s.retire(wireKey(wireID))
		return nil, err
	}
	select {
	case raw := <-p.response:
		return raw, nil
	case <-ctx.Done():
		s.retire(wireKey(wireID))
		return nil, ctx.Err()
	case <-s.closed:
		return nil, s.sessionErr()
	}
}

func (s *Session) Notify(ctx context.Context, method string, params any) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	select {
	case <-s.closed:
		return s.sessionErr()
	default:
	}
	return s.writeMessage(map[string]any{"jsonrpc": "2.0", "method": method, "params": params})
}
func (s *Session) OpenSubscription(ctx context.Context, callerID json.RawMessage, notifications map[string]any) (*Subscription, error) {
	wireID := s.nextWireID()
	sub := newSubscription(wireID)
	p := &pendingRequest{callerID: append(json.RawMessage(nil), callerID...), response: make(chan json.RawMessage, 1), sub: sub}
	if err := s.register(wireKey(wireID), p, sub); err != nil {
		return nil, err
	}
	if err := s.writeMessage(map[string]any{
		"jsonrpc": "2.0", "id": wireID, "method": "subscriptions/listen",
		"params": map[string]any{"notifications": notifications},
	}); err != nil {
		s.retire(wireKey(wireID))
		return nil, err
	}
	select {
	case err := <-sub.ack:
		if err != nil {
			return nil, err
		}
		return sub, nil
	case raw := <-p.response:
		var response map[string]json.RawMessage
		_ = json.Unmarshal(raw, &response)
		if rpcErr, ok := response["error"]; ok {
			return nil, fmt.Errorf("subscriptions/listen rejected: %s", string(rpcErr))
		}
		return nil, errors.New("subscriptions/listen ended before acknowledgement")
	case <-ctx.Done():
		s.retire(wireKey(wireID))
		sub.finish(ctx.Err())
		return nil, ctx.Err()
	case <-s.closed:
		return nil, s.sessionErr()
	}
}

func (s *Session) CancelSubscription(ctx context.Context, sub *Subscription) error {
	if sub == nil {
		return nil
	}
	if err := s.writeMessage(map[string]any{
		"jsonrpc": "2.0", "method": "notifications/cancelled",
		"params": map[string]any{"requestId": sub.ID, "reason": "G0 test cancellation"},
	}); err != nil {
		return err
	}
	select {
	case <-sub.done:
		return sub.Err()
	case <-ctx.Done():
		return ctx.Err()
	case <-s.closed:
		return s.sessionErr()
	}
}

func (s *Session) register(id string, p *pendingRequest, sub *Subscription) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	select {
	case <-s.closed:
		return s.errOrClosedLocked()
	default:
	}
	s.pending[id] = p
	if sub != nil {
		s.subs[id] = sub
	}
	return nil
}

func (s *Session) retire(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.retireLocked(id)
}

func (s *Session) retireLocked(id string) {
	delete(s.pending, id)
	delete(s.subs, id)
	if _, exists := s.retired[id]; exists {
		return
	}
	s.retired[id] = struct{}{}
	s.retiredOrder = append(s.retiredOrder, id)
	if len(s.retiredOrder) > maxRetiredWireIDs {
		oldest := s.retiredOrder[0]
		s.retiredOrder = s.retiredOrder[1:]
		delete(s.retired, oldest)
	}
}

func (s *Session) writeMessage(v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	raw = append(raw, '\n')
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	select {
	case <-s.closed:
		return s.sessionErr()
	default:
	}
	err = writeFull(s.conn, raw)
	if err != nil {
		s.failSession(fmt.Errorf("write stdio frame: %w", err))
	}
	return err
}

func writeFull(w io.Writer, data []byte) error {
	for len(data) > 0 {
		n, err := w.Write(data)
		if n > 0 {
			data = data[n:]
		}
		if err != nil {
			return err
		}
		if n == 0 {
			return io.ErrShortWrite
		}
	}
	return nil
}

func (s *Session) readLoop() {
	scanner := bufio.NewScanner(s.conn)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for scanner.Scan() {
		raw := append(json.RawMessage(nil), scanner.Bytes()...)
		s.route(raw)
	}
	err := scanner.Err()
	if err == nil {
		err = io.EOF
	}
	s.failSession(fmt.Errorf("%w: %v", ErrSessionClosed, err))
}

func (s *Session) route(raw json.RawMessage) {
	var msg map[string]json.RawMessage
	if err := json.Unmarshal(raw, &msg); err != nil {
		s.failSession(fmt.Errorf("invalid JSON-RPC frame: %w", err))
		return
	}
	if id, ok := msg["id"]; ok {
		key := string(id)
		s.mu.Lock()
		p := s.pending[key]
		if p != nil {
			delete(s.pending, key)
			delete(s.subs, key)
		}
		_, retired := s.retired[key]
		s.mu.Unlock()
		if p == nil {
			if retired {
				return
			}
			s.failSession(fmt.Errorf("response for unknown wire id %s", key))
			return
		}
		if p.sub != nil {
			p.sub.finish(nil)
		}
		if len(p.callerID) > 0 {
			msg["id"] = p.callerID
			restored, err := json.Marshal(msg)
			if err == nil {
				raw = restored
			}
		}
		select {
		case p.response <- raw:
		default:
		}
		return
	}

	method := ""
	_ = json.Unmarshal(msg["method"], &method)
	if method == "" {
		return
	}
	var params map[string]json.RawMessage
	_ = json.Unmarshal(msg["params"], &params)
	var meta map[string]json.RawMessage
	_ = json.Unmarshal(params["_meta"], &meta)
	var subID string
	_ = json.Unmarshal(meta["io.modelcontextprotocol/subscriptionId"], &subID)
	if subID == "" {
		select {
		case s.Events <- Event{Raw: raw}:
		default:
			s.failSession(ErrNotificationOverflow)
		}
		return
	}

	s.mu.Lock()
	sub := s.subs[wireKey(subID)]
	s.mu.Unlock()
	if sub == nil {
		return
	}
	if method == "notifications/subscriptions/acknowledged" {
		select {
		case sub.ack <- nil:
		default:
		}
		return
	}
	select {
	case sub.Events <- Event{Raw: raw}:
	default:
		s.mu.Lock()
		s.retireLocked(wireKey(subID))
		s.mu.Unlock()
		sub.finish(ErrSubscriptionOverflow)
	}
}

func (s *Session) failSession(err error) {
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.err = err
		pending := s.pending
		s.pending = make(map[string]*pendingRequest)
		s.subs = make(map[string]*Subscription)
		close(s.closed)
		s.mu.Unlock()
		_ = s.conn.Close()
		for _, p := range pending {
			if p.sub != nil {
				select {
				case p.sub.ack <- err:
				default:
				}
				p.sub.finish(err)
			}
		}
	})
}

func (s *Session) Close() error {
	err := s.conn.Close()
	s.failSession(ErrSessionClosed)
	return err
}

func (s *Session) sessionErr() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.errOrClosedLocked()
}

func (s *Session) errOrClosedLocked() error {
	if s.err != nil {
		return s.err
	}
	return ErrSessionClosed
}

// Keep the prototype's timing assertions deterministic without using sleeps in
// the router itself. The fixture uses this helper only for bounded test delays.
func boundedDelay(ms int) {
	if ms > 0 && ms <= 2000 {
		time.Sleep(time.Duration(ms) * time.Millisecond)
	}
}
