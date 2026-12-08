Name:           tafi
Version:        0.4.0
Release:        1%{?dist}
Summary:        Lightweight text editor for Linux
License:        LicenseRef-Unspecified
URL:            https://seyuga.ru/tafi/
Source0:        %{name}-%{version}.tar.gz
BuildRequires:  cargo
BuildRequires:  pkgconfig(gtk4) >= 4.10
Requires:       gtk4 >= 4.10
Obsoletes:      rievy < 0.4.0
Obsoletes:      linva < 0.4.0

%description
A text editor for notes, settings and logs.

%prep
%autosetup

%build
cargo build --release --locked --offline

%install
target="${CARGO_TARGET_DIR:-target}"
install -Dm755 "$target/release/tafi" %{buildroot}%{_bindir}/tafi
install -Dm644 packaging/io.github.seyuga.tafi.desktop %{buildroot}%{_datadir}/applications/io.github.seyuga.tafi.desktop
for icon in packaging/icons/hicolor/*/apps/io.github.seyuga.tafi.png; do
    install -Dm644 "$icon" "%{buildroot}%{_datadir}/${icon#packaging/}"
done

%files
%{_bindir}/tafi
%{_datadir}/applications/io.github.seyuga.tafi.desktop
%{_datadir}/icons/hicolor/*/apps/io.github.seyuga.tafi.png
