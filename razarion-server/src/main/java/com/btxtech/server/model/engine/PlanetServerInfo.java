package com.btxtech.server.model.engine;

/**
 * One planet and the server that runs it, for the backend page: what a server has in memory - the
 * connections, the bases - only that server can tell.
 */
public class PlanetServerInfo {
    private int planetId;
    private String name;
    /** What goes in front of /rest to reach that server, empty for the root. */
    private String path;
    /** The first level played there. */
    private int minimalLevel;

    public int getPlanetId() {
        return planetId;
    }

    public void setPlanetId(int planetId) {
        this.planetId = planetId;
    }

    public PlanetServerInfo planetId(int planetId) {
        setPlanetId(planetId);
        return this;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public PlanetServerInfo name(String name) {
        setName(name);
        return this;
    }

    public String getPath() {
        return path;
    }

    public void setPath(String path) {
        this.path = path;
    }

    public PlanetServerInfo path(String path) {
        setPath(path);
        return this;
    }

    public int getMinimalLevel() {
        return minimalLevel;
    }

    public void setMinimalLevel(int minimalLevel) {
        this.minimalLevel = minimalLevel;
    }

    public PlanetServerInfo minimalLevel(int minimalLevel) {
        setMinimalLevel(minimalLevel);
        return this;
    }
}
