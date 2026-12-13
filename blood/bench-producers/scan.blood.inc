    let best: Option<str> = .None
    for e in s.planned {
        let key: str = e.key
        if thermite.is_under(reference, key) {
            let better: bool = match best { .Some(b) => key.len > b.len, .None => true }
            if better { best = .Some(key.clone()) }
        }
    }
    match best {
        .Some(b) => [b],
        .None => [],
    }
}
