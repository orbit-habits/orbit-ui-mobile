#include "../src-tauri/native/windows/channel.h"
#include <cassert>
#include <memory>
#include <stdexcept>
#include <string>

using Clock = std::chrono::system_clock;
struct Channel {
    struct Endpoint { std::string uri; Clock::time_point expiry; int closes = 0; };
    std::shared_ptr<Endpoint> endpoint;
    Channel(std::nullptr_t = nullptr) {}
    Channel(std::string uri, Clock::time_point expiry) : endpoint(std::make_shared<Endpoint>(Endpoint{uri, expiry})) {}
    explicit operator bool() const { return static_cast<bool>(endpoint); }
    Clock::time_point ExpirationTime() const { return endpoint->expiry; }
    void Close() { endpoint->closes++; }
};

int main() {
    Clock::time_point now{};
    Channel channel;
    int registrations = 0;
    auto create = [&]() {
        registrations++;
        return Channel{registrations == 1 ? "previous" : "replacement", now + std::chrono::hours(24 * 30)};
    };
    renew_channel(channel, now, create);
    assert(channel.endpoint->uri == "previous");
    auto previous = channel.endpoint;
    now += std::chrono::hours(24 * 30) + std::chrono::seconds(1);
    renew_channel(channel, now, create);
    assert(channel.endpoint->uri == "replacement");
    assert(previous->closes == 1);
    renew_channel(channel, now, create);
    assert(channel.endpoint->uri == "replacement");
    assert(registrations == 2);
    now = channel.ExpirationTime() - std::chrono::hours(1);
    renew_channel(channel, now, create);
    assert(registrations == 3);

    // WHY: The web app drops a registration failure that a later try ends and reports the others, so each FAILED send names its reason.
    int failures = 0;
    std::string reason;
    auto emit = [&](int kind, std::string const& payload) { if (kind == 7) { failures++; reason = payload; } };
    Channel none;
    assert(!renew_or_fail(none, now, []() { return Channel{}; }, emit));
    assert(failures == 1 && reason == "registration");
    Channel fresh;
    assert(renew_or_fail(fresh, now, [&]() { return Channel{"fresh", now + std::chrono::hours(24)}; }, emit));
    assert(failures == 1);
    run_request([]() { throw std::runtime_error("native"); }, emit);
    assert(failures == 2 && reason == "internal");
    run_request([&]() { Channel late; renew_or_fail(late, now, []() -> Channel { throw 1; }, emit); }, emit);
    assert(failures == 3 && reason == "internal");
    run_request([]() {}, emit);
    assert(failures == 3);
}
