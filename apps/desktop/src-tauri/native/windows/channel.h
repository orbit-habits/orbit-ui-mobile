#pragma once
#include <chrono>

template <typename Channel, typename Time, typename Create>
void renew_channel(Channel& channel, Time now, Create create) {
    if (!channel || channel.ExpirationTime() <= now + std::chrono::hours(2)) {
        if (channel) channel.Close();
        channel = nullptr;
        channel = create();
    }
}

// A FAILED send names its reason (kind 7). The platform retries a channel request itself, so a channel that stays null is
// a failure that a later request may pass: reason "registration".
template <typename Channel, typename Time, typename Create, typename Emit>
bool renew_or_fail(Channel& channel, Time now, Create create, Emit emit) {
    renew_channel(channel, now, create);
    if (channel) return true;
    emit(7, "registration");
    return false;
}

// An exception that escapes a request is a defect: reason "internal".
template <typename Body, typename Emit>
void run_request(Body body, Emit emit) {
    try { body(); } catch (...) { emit(7, "internal"); }
}
