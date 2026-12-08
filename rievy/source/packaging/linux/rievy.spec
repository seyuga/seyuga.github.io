Name:           rievy
Version:        0.3.0
Release:        1%{?dist}
Summary:        Lightweight text editor for Linux
License:        LicenseRef-Unspecified
URL:            https://seyuga.ru/rievy/
Source0:        %{name}-%{version}.tar.gz
BuildRequires:  cargo
BuildRequires:  pkgconfig(gtk4) >= 4.10
Requires:       gtk4 >= 4.10

%description
A text editor for notes, settings and logs.

%prep
%autosetup

%build
cargo build --release --locked --offline

%install
target="${CARGO_TARGET_DIR:-target}"
install -Dm755 "$target/release/rievy" %{buildroot}%{_bindir}/rievy
install -Dm644 packaging/io.github.seyuga.rievy.desktop %{buildroot}%{_datadir}/applications/io.github.seyuga.rievy.desktop
for icon in packaging/icons/hicolor/*/apps/io.github.seyuga.rievy.png; do
    install -Dm644 "$icon" "%{buildroot}%{_datadir}/${icon#packaging/}"
done

%files
%{_bindir}/rievy
%{_datadir}/applications/io.github.seyuga.rievy.desktop
%{_datadir}/icons/hicolor/*/apps/io.github.seyuga.rievy.png
